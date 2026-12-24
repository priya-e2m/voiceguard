import logging

from fastapi import APIRouter, BackgroundTasks, Depends, File, HTTPException, UploadFile, status
from rq import Queue
from sqlalchemy.orm import Session
from sqlalchemy import case, func, text

from app.database import SessionLocal, get_db
from app.auth.jwt import get_current_user
from app.models import BrandGuide, Client, GuideChunk, IngestionJob, Review, Rule, Suggestion
from app.schemas import (
    ClientCreate,
    ClientDetailOut,
    ClientOut,
    GuideChunkOut,
    GuideUploadResponse,
    GuideVersionOut,
    IngestionJobOut,
    IngestionRetryRequest,
    RetrievalMatchOut,
    RetrievalTestRequest,
    RuleOut,
)
from app.services.cache import get_redis_client, invalidate_rules_cache
from app.services.embeddings import get_embedding_provider
from app.services.ingestion import (
    create_ingestion_job,
    extract_text_from_upload,
    run_ingestion_pipeline,
)
from app.services.retrieval import retrieve_client_chunks

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/clients", tags=["clients"])


def reserve_ingestion(db, client_id, exclude=None):
    db.execute(text("select pg_advisory_xact_lock(hashtextextended(:key,0))"), {"key":"ingest:"+str(client_id)})
    q=db.query(IngestionJob).filter(IngestionJob.client_id==client_id, IngestionJob.status.in_(["pending","processing"]))
    if exclude: q=q.filter(IngestionJob.id!=exclude)
    if q.first():
        raise HTTPException(409, "An ingestion is already running for this client.")

def run_guide_ingestion_job(guide_id: str, job_id: str, owner_id: str, from_step: str | None = None) -> None:
    """Background job to run the 7-step ingestion pipeline for a BrandGuide."""
    db = SessionLocal()
    try:
        db.info["owner_id"] = owner_id
        guide = db.query(BrandGuide).filter(BrandGuide.id == guide_id).first()
        if not guide or not db.query(Client).filter(Client.id==guide.client_id, Client.owner_id==owner_id).first():
            return
        job = (
            db.query(IngestionJob).filter(IngestionJob.id == job_id, IngestionJob.guide_id == guide_id,
                                          IngestionJob.client_id == guide.client_id).first()
            if job_id
            else db.query(IngestionJob)
            .filter(IngestionJob.guide_id == guide_id)
            .order_by(IngestionJob.started_at.desc())
            .first()
        )
        if not job:
            job = create_ingestion_job(db, guide)
            db.commit()
        try:
            from app.services.operations import operation, OperationCancelled
            with operation(guide.client_id):
                run_ingestion_pipeline(db, guide=guide, job=job, from_step=from_step)
                invalidate_rules_cache(guide.client_id)
        except OperationCancelled:
            db.rollback()
        except Exception as exc:
            logger.warning("Guide ingestion failed for guide_id=%s (%s)", guide_id, type(exc).__name__)
    finally:
        db.close()


@router.get("", response_model=list[ClientOut])
def list_clients(db: Session = Depends(get_db)) -> list[dict]:
    clients = db.query(Client).filter(Client.archived.is_(False)).order_by(Client.created_at.asc()).all()
    if not clients:
        return []
    client_ids = [client.id for client in clients]
    latest_guides = db.query(
        BrandGuide.client_id.label("client_id"),
        func.max(BrandGuide.created_at).label("created_at"),
    ).filter(BrandGuide.client_id.in_(client_ids)).group_by(BrandGuide.client_id).subquery()
    guides = db.query(BrandGuide).join(
        latest_guides,
        (BrandGuide.client_id == latest_guides.c.client_id)
        & (BrandGuide.created_at == latest_guides.c.created_at),
    ).all()
    guide_by_client = {guide.client_id: guide for guide in guides}
    guide_ids = [guide.id for guide in guides]
    rules_by_guide = dict(db.query(Rule.guide_id, func.count(Rule.id))
                          .filter(Rule.guide_id.in_(guide_ids)).group_by(Rule.guide_id).all()) if guide_ids else {}
    chunks_by_guide = dict(db.query(GuideChunk.guide_id, func.count(GuideChunk.id))
                           .filter(GuideChunk.guide_id.in_(guide_ids)).group_by(GuideChunk.guide_id).all()) if guide_ids else {}
    # Review scores are aggregated once for the whole client list; no workspace
    # endpoint is called separately for each card.
    review_scores = db.query(
        Review.id.label("review_id"), Review.client_id.label("client_id"),
        func.greatest(0, 100 - func.coalesce(func.sum(case(
            (Suggestion.status == "pending", case((Suggestion.source == "code", 10), else_=5)),
            else_=0,
        )), 0)).label("score"),
    ).outerjoin(Suggestion, Suggestion.review_id == Review.id) \
     .filter(Review.client_id.in_(client_ids)).group_by(Review.id, Review.client_id).subquery()
    review_summary = {client_id: (score, last_review) for client_id, score, last_review in
                      db.query(review_scores.c.client_id, func.avg(review_scores.c.score), func.max(Review.created_at))
                      .join(Review, Review.id == review_scores.c.review_id)
                      .group_by(review_scores.c.client_id).all()}
    result = []
    for client in clients:
        guide = guide_by_client.get(client.id)
        result.append({
            "id": client.id,
            "name": client.name,
            "industry": client.industry,
            "brand_voice": client.brand_voice,
            "created_at": client.created_at,
            "guide_status": "Indexed" if guide and guide.status == "indexed" else "Pending",
            "rules_count": rules_by_guide.get(guide.id, 0) if guide else 0,
            "chunks_count": chunks_by_guide.get(guide.id, 0) if guide else 0,
            "score": round(float(review_summary[client.id][0]), 2) if client.id in review_summary else None,
            "last_review": review_summary.get(client.id, (None, None))[1],
            "max_length": client.max_length,
        })
    return result


@router.post("", response_model=ClientOut, status_code=status.HTTP_201_CREATED)
def create_client(payload: ClientCreate, db: Session = Depends(get_db), user=Depends(get_current_user)) -> Client:
    existing = db.query(Client).filter(Client.name == payload.name).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Client '{payload.name}' already exists.",
        )
    client = Client(
        owner_id=user.id,
        name=payload.name,
        industry=payload.industry,
        brand_voice=payload.brand_voice,
    )
    db.add(client)
    db.commit()
    db.refresh(client)
    return client


@router.get("/{client_id}", response_model=ClientDetailOut)
def get_client(client_id: str, db: Session = Depends(get_db)) -> ClientDetailOut:
    client = db.query(Client).filter(Client.id == client_id).first()
    if not client:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Client not found.")
    latest_guide = (
        db.query(BrandGuide)
        .filter(BrandGuide.client_id == client_id)
        .order_by(BrandGuide.created_at.desc())
        .first()
    )
    return ClientDetailOut(
        id=client.id,
        name=client.name,
        industry=client.industry,
        brand_voice=client.brand_voice,
        created_at=client.created_at,
        guide_status=latest_guide.status if latest_guide else None,
    )


@router.post("/{client_id}/guides", response_model=GuideUploadResponse, status_code=status.HTTP_202_ACCEPTED)
async def upload_brand_guide(
    client_id: str,
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    user=Depends(get_current_user),
) -> GuideUploadResponse:
    client = db.query(Client).filter(Client.id == client_id).first()
    if not client:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Client not found.")

    filename = file.filename or "guide.md"
    if not filename.lower().endswith(".md") or file.content_type not in ("text/markdown","text/x-markdown","text/plain"):
        raise HTTPException(415, "Upload a Markdown (.md) file.")
    content = await file.read(1048577)
    if len(content)>1048576:
        raise HTTPException(413, "Upload exceeds 1 MB.")
    try:
        if content.lstrip().startswith(b"%PDF-") or b"\x00" in content:
            raise ValueError()
        content.decode("utf-8")
    except (ValueError, UnicodeDecodeError):
        raise HTTPException(415, "Upload a UTF-8 Markdown file.") from None
    try:
        raw_text = extract_text_from_upload(filename, content)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    if not raw_text:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Uploaded brand guide is empty.")

    reserve_ingestion(db, client_id)
    existing_count = db.query(BrandGuide).filter(BrandGuide.client_id == client_id).count()
    guide = BrandGuide(
        client_id=client_id,
        filename=filename,
        raw_text=raw_text,
        version=existing_count + 1,
        status="pending",
        is_active=False,
    )
    db.add(guide)
    db.flush()
    job = create_ingestion_job(db, guide, file_size_bytes=len(content))
    db.commit()
    db.refresh(guide)

    invalidate_rules_cache(client_id)

    background_tasks.add_task(run_guide_ingestion_job, guide.id, job.id, user.id)

    return GuideUploadResponse(
        guide_id=guide.id,
        status=guide.status,
    )


@router.get("/{client_id}/rules", response_model=list[RuleOut])
def list_client_rules(client_id: str, db: Session = Depends(get_db)) -> list[Rule]:
    client = db.query(Client).filter(Client.id == client_id).first()
    if not client:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Client not found.")
    active=db.query(BrandGuide.id).filter(BrandGuide.client_id==client_id,
        BrandGuide.is_active.is_(True)).order_by(BrandGuide.created_at.desc()).first()
    return db.query(Rule).filter(Rule.client_id==client_id,Rule.guide_id==active[0]).all() if active else []


@router.get("/{client_id}/guides", response_model=list[GuideVersionOut])
def list_client_guides(client_id: str, db: Session = Depends(get_db)) -> list[BrandGuide]:
    client = db.query(Client).filter(Client.id == client_id).first()
    if not client:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Client not found.")
    guides = (
        db.query(BrandGuide)
        .filter(BrandGuide.client_id == client_id)
        .order_by(BrandGuide.version.desc())
        .all()
    )
    return [GuideVersionOut.model_validate(g).model_copy(update={
        "chunks_count":len(g.chunks),"rules_count":len(g.rules)}) for g in guides]


@router.get("/{client_id}/guides/{guide_id}/ingestion", response_model=IngestionJobOut)
def get_guide_ingestion_status(
    client_id: str,
    guide_id: str,
    db: Session = Depends(get_db),
) -> IngestionJob:
    guide = (
        db.query(BrandGuide)
        .filter(BrandGuide.id == guide_id, BrandGuide.client_id == client_id)
        .first()
    )
    if not guide:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Brand guide not found.")

    job = (
        db.query(IngestionJob)
        .filter(IngestionJob.guide_id == guide_id, IngestionJob.client_id == client_id)
        .order_by(IngestionJob.started_at.desc())
        .first()
    )
    if not job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ingestion job not found.")
    return job


@router.post("/{client_id}/guides/{guide_id}/ingestion/retry", response_model=IngestionJobOut)
def retry_guide_ingestion(
    client_id: str,
    guide_id: str,
    background_tasks: BackgroundTasks,
    payload: IngestionRetryRequest | None = None,
    db: Session = Depends(get_db),
    user=Depends(get_current_user),
) -> IngestionJob:
    guide = (
        db.query(BrandGuide)
        .filter(BrandGuide.id == guide_id, BrandGuide.client_id == client_id)
        .first()
    )
    if not guide:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Brand guide not found.")

    job = (
        db.query(IngestionJob)
        .filter(IngestionJob.guide_id == guide_id, IngestionJob.client_id == client_id)
        .order_by(IngestionJob.started_at.desc())
        .first()
    )
    if not job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ingestion job not found.")

    reserve_ingestion(db, client_id, job.id)
    from app.config import get_settings
    settings = get_settings()
    mismatch = guide.embedding_model != settings.embedding_model or guide.embedding_dim != settings.embedding_dimension
    from_step = "embedded" if mismatch else (payload.from_step if payload else None)
    job.status = "processing"
    job.error = None
    db.commit()
    db.refresh(job)

    background_tasks.add_task(run_guide_ingestion_job, guide.id, job.id, user.id, from_step)

    return job


@router.get("/{client_id}/guides/{guide_id}/text")
def get_guide_text(client_id: str, guide_id: str, db: Session = Depends(get_db)):
    guide=db.query(BrandGuide).filter(BrandGuide.id==guide_id, BrandGuide.client_id==client_id).first()
    if not guide:
        raise HTTPException(status_code=404, detail="Brand guide not found.")
    return {"filename":guide.filename,"text":guide.raw_text}

@router.get("/{client_id}/guides/{guide_id}/chunks", response_model=list[GuideChunkOut])
def list_guide_chunks(
    client_id: str,
    guide_id: str,
    db: Session = Depends(get_db),
) -> list[GuideChunk]:
    guide = (
        db.query(BrandGuide)
        .filter(BrandGuide.id == guide_id, BrandGuide.client_id == client_id)
        .first()
    )
    if not guide:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Brand guide not found.")
    return (
        db.query(GuideChunk)
        .filter(GuideChunk.guide_id == guide_id, GuideChunk.client_id == client_id)
        .order_by(GuideChunk.created_at.asc())
        .all()
    )


@router.post("/{client_id}/retrieval-test", response_model=list[RetrievalMatchOut])
def test_client_retrieval(
    client_id: str,
    payload: RetrievalTestRequest,
    db: Session = Depends(get_db),
) -> list[RetrievalMatchOut]:
    client = db.query(Client).filter(Client.id == client_id).first()
    if not client:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Client not found.")

    provider = get_embedding_provider()
    query_vector = provider.embed_texts([payload.query])[0]
    retrieved = retrieve_client_chunks(
        db,
        client_id=client_id,
        query_embedding=query_vector,
        limit=payload.top_k,
    )

    chunk_ids = [r.id for r in retrieved]
    chunks_by_id: dict[str, GuideChunk] = {}
    if chunk_ids:
        rows = (
            db.query(GuideChunk)
            .filter(GuideChunk.id.in_(chunk_ids), GuideChunk.client_id == client_id)
            .all()
        )
        chunks_by_id = {c.id: c for c in rows}

    matches: list[RetrievalMatchOut] = []
    for idx, item in enumerate(retrieved):
        chunk = chunks_by_id.get(item.id)
        matches.append(
            RetrievalMatchOut(
                chunk_id=item.id,
                guide_id=chunk.guide_id if chunk else "",
                section=chunk.section if chunk else "General",
                content=item.content,
                similarity=round(max(0.0, 1.0 - idx * 0.05), 4),
            )
        )
    return matches



