from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Client, Rule
from app.schemas import ClientCreate, ClientOut, GuideUploadResponse, RuleOut
from app.services.ingestion import ingest_brand_guide

router = APIRouter(prefix="/clients", tags=["clients"])


@router.get("", response_model=list[ClientOut])
def list_clients(db: Session = Depends(get_db)) -> list[Client]:
    return db.query(Client).order_by(Client.created_at.asc()).all()


@router.post("", response_model=ClientOut, status_code=status.HTTP_201_CREATED)
def create_client(payload: ClientCreate, db: Session = Depends(get_db)) -> Client:
    existing = db.query(Client).filter(Client.name == payload.name).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Client '{payload.name}' already exists.",
        )
    client = Client(
        name=payload.name,
        industry=payload.industry,
        brand_voice=payload.brand_voice,
    )
    db.add(client)
    db.commit()
    db.refresh(client)
    return client


@router.post("/{client_id}/guides", response_model=GuideUploadResponse, status_code=status.HTTP_201_CREATED)
async def upload_brand_guide(
    client_id: str,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
) -> GuideUploadResponse:
    client = db.query(Client).filter(Client.id == client_id).first()
    if not client:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Client not found.")

    content = await file.read()
    try:
        guide, chunks_count, rules_count = ingest_brand_guide(
            db=db,
            client_id=client_id,
            filename=file.filename or "guide.md",
            content=content,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    return GuideUploadResponse(
        guide_id=guide.id,
        status=guide.status,
        chunks_count=chunks_count,
        rules_count=rules_count,
    )


@router.get("/{client_id}/rules", response_model=list[RuleOut])
def list_client_rules(client_id: str, db: Session = Depends(get_db)) -> list[Rule]:
    client = db.query(Client).filter(Client.id == client_id).first()
    if not client:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Client not found.")
    return db.query(Rule).filter(Rule.client_id == client_id).all()
