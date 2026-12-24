import difflib
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import case, func
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import ActivityEvent, Client, Draft, DraftVersion, Review, Rule, Suggestion
from app.schemas import (
    ActivityEventOut,
    DiffOut,
    DraftCreate,
    DraftDetailOut,
    DraftOut,
    DraftUpdate,
    DraftVersionOut,
    ReviewOut,
    SuggestionOut,
    ViolatedRuleStat,
    WorkspaceStatsOut,
)
from app.services.review_service import create_review

router = APIRouter(prefix="/clients/{client_id}", tags=["workspaces"])

PAGE_SIZE = 20
AUTOSAVE_COLLAPSE_SECONDS = 60


def _get_client_or_404(db: Session, client_id: str) -> Client:
    client = db.query(Client).filter(Client.id == client_id).first()
    if not client:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Client not found.")
    return client


def _get_draft_or_404(db: Session, client_id: str, draft_id: str) -> Draft:
    draft = (
        db.query(Draft)
        .filter(Draft.id == draft_id, Draft.client_id == client_id)
        .first()
    )
    if not draft:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Draft not found.")
    return draft


def _ensure_aware(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


def _compute_score(suggestions: list[Suggestion]) -> int:
    penalty = 0
    for s in suggestions:
        penalty += 10 if s.source == "code" else 5
    return max(0, 100 - penalty)

def _current_score(db: Session, draft: Draft) -> int | None:
    review=db.query(Review).filter(Review.client_id==draft.client_id,Review.draft_id==draft.id).order_by(
        Review.created_at.desc()).first()
    if not review:
        return None
    return _compute_score([s for s in review.suggestions if s.status=="pending"])

def _workspace_scores(db: Session, client_id: str) -> list[int]:
    scores=[_current_score(db,d) for d in db.query(Draft).filter(
        Draft.client_id==client_id,Draft.status!="archived").all()]
    return [score for score in scores if score is not None]


@router.get("/workspace", response_model=WorkspaceStatsOut)
def get_workspace_stats(client_id: str, db: Session = Depends(get_db)) -> WorkspaceStatsOut:
    _get_client_or_404(db, client_id)

    drafts_count = db.query(func.count(Draft.id)).filter(Draft.client_id == client_id).scalar() or 0
    reviews_count = db.query(func.count(Review.id)).filter(Review.client_id == client_id).scalar() or 0
    scores=_workspace_scores(db,client_id)
    avg_score_raw=sum(scores)/len(scores) if scores else None
    avg_score = round(float(avg_score_raw), 2) if avg_score_raw is not None else None

    last_activity = (
        db.query(func.max(ActivityEvent.created_at))
        .filter(ActivityEvent.client_id == client_id)
        .scalar()
    )

    violated_rows = (
        db.query(
            Rule.id,
            Rule.pattern,
            Rule.rule_type,
            func.count(Suggestion.id).label("cnt"),
        )
        .join(Suggestion, Suggestion.rule_id == Rule.id)
        .filter(Rule.client_id == client_id)
        .group_by(Rule.id, Rule.pattern, Rule.rule_type)
        .order_by(func.count(Suggestion.id).desc())
        .limit(5)
        .all()
    )
    most_violated_rules = [
        ViolatedRuleStat(
            rule_id=row.id,
            pattern=row.pattern,
            rule_type=row.rule_type,
            count=row.cnt,
        )
        for row in violated_rows
    ]
    counts = dict(db.query(Draft.status, func.count(Draft.id)).filter(
        Draft.client_id == client_id).group_by(Draft.status).all())
    issues = db.query(Suggestion.issue_type, func.count(Suggestion.id)).join(
        Review, Suggestion.review_id == Review.id).filter(
        Review.client_id == client_id).group_by(Suggestion.issue_type).order_by(
        func.count(Suggestion.id).desc()).all()
    daily = db.query(func.date(Review.created_at), Suggestion.source, func.count(Suggestion.id)).select_from(
        Review).outerjoin(Suggestion, Suggestion.review_id == Review.id).filter(
        Review.client_id == client_id).group_by(func.date(Review.created_at), Suggestion.source).all()
    # Calculate each review's score using the same penalties as the workspace reviewer.
    review_rows = db.query(Review).filter(Review.client_id == client_id).all()
    days = {}
    for review in review_rows:
        days.setdefault(str(review.created_at.date()), []).append(_compute_score(review.suggestions))

    return WorkspaceStatsOut(
        client_id=client_id,
        drafts_count=drafts_count,
        reviews_count=reviews_count,
        avg_score=avg_score,
        last_activity=last_activity,
        most_violated_rules=most_violated_rules,
        active_drafts=sum(v for k,v in counts.items() if k != "archived"),
        in_review_drafts=counts.get("in_review",0),
        finalized_drafts=counts.get("finalized",0),
        archived_drafts=counts.get("archived",0),
        score_trend=[{"date":day,"score":round(sum(values)/len(values))} for day,values in sorted(days.items())],
        top_issue_types=[{"issue_type":name,"count":count} for name,count in issues],
    )


@router.get("/drafts", response_model=list[DraftOut])
def list_drafts(
    client_id: str,
    status_filter: Optional[str] = Query(default=None, alias="status"),
    q: Optional[str] = Query(default=None),
    sort: str = Query(default="updated_at"),
    page: int = Query(default=1, ge=1),
    db: Session = Depends(get_db),
) -> list[DraftOut]:
    _get_client_or_404(db, client_id)

    query = db.query(Draft).filter(Draft.client_id == client_id)
    if status_filter:
        query = query.filter(Draft.status == status_filter)
    if q:
        pattern = f"%{q}%"
        query = query.filter(Draft.title.ilike(pattern) | Draft.current_text.ilike(pattern))

    if sort == "created_at":
        query = query.order_by(Draft.created_at.desc())
    elif sort == "title":
        query = query.order_by(Draft.title.asc())
    else:
        query = query.order_by(Draft.updated_at.desc())

    offset = (page - 1) * PAGE_SIZE
    rows = query.offset(offset).limit(PAGE_SIZE).all()
    draft_ids = [draft.id for draft in rows]
    if not draft_ids:
        return []
    version_counts = dict(db.query(DraftVersion.draft_id, func.count(DraftVersion.id))
                          .filter(DraftVersion.draft_id.in_(draft_ids))
                          .group_by(DraftVersion.draft_id).all())
    review_stats = {draft_id: (count, last_review) for draft_id, count, last_review in
                    db.query(Review.draft_id, func.count(Review.id), func.max(Review.created_at))
                    .filter(Review.client_id == client_id, Review.draft_id.in_(draft_ids))
                    .group_by(Review.draft_id).all()}
    latest_review = db.query(
        Review.draft_id.label("draft_id"), func.max(Review.created_at).label("created_at")
    ).filter(Review.client_id == client_id, Review.draft_id.in_(draft_ids)).group_by(Review.draft_id).subquery()
    penalty = func.coalesce(func.sum(case(
        (Suggestion.status == "pending", case((Suggestion.source == "code", 10), else_=5)),
        else_=0,
    )), 0)
    latest_scores = dict(db.query(Review.draft_id, penalty)
                         .join(latest_review, (Review.draft_id == latest_review.c.draft_id)
                               & (Review.created_at == latest_review.c.created_at))
                         .outerjoin(Suggestion, Suggestion.review_id == Review.id)
                         .group_by(Review.draft_id).all())
    return [DraftOut.model_validate(draft).model_copy(update={
        "version_count": version_counts.get(draft.id, 0) or 1,
        "review_count": review_stats.get(draft.id, (0, None))[0],
        "last_reviewed_at": review_stats.get(draft.id, (0, None))[1],
        "latest_score": max(0, 100 - int(latest_scores.get(draft.id, 0))) if draft.id in latest_scores else None,
    }) for draft in rows]


@router.post("/drafts", response_model=DraftDetailOut, status_code=status.HTTP_201_CREATED)
def create_draft(
    client_id: str,
    payload: DraftCreate,
    db: Session = Depends(get_db),
) -> DraftDetailOut:
    _get_client_or_404(db, client_id)

    draft = Draft(
        client_id=client_id,
        title=payload.title,
        current_text=payload.current_text,
        status="draft",
        writer_name=payload.writer_name,
    )
    db.add(draft)
    db.flush()

    version = DraftVersion(
        draft_id=draft.id,
        client_id=client_id,
        version_number=1,
        text=payload.current_text,
        change_type="created",
        summary="Initial draft created",
    )
    db.add(version)

    event = ActivityEvent(
        client_id=client_id,
        draft_id=draft.id,
        event_type="draft_created",
        event_metadata={"title": draft.title, "writer_name": draft.writer_name},
    )
    db.add(event)
    db.commit()
    db.refresh(draft)
    return DraftDetailOut.model_validate(draft)


@router.get("/drafts/{draft_id}", response_model=DraftDetailOut)
def get_draft(
    client_id: str,
    draft_id: str,
    db: Session = Depends(get_db),
) -> DraftDetailOut:
    draft = _get_draft_or_404(db, client_id, draft_id)
    return DraftDetailOut.model_validate(draft).model_copy(update={"latest_score":_current_score(db,draft)})


@router.patch("/drafts/{draft_id}", response_model=DraftDetailOut)
def update_draft(
    client_id: str,
    draft_id: str,
    payload: DraftUpdate,
    db: Session = Depends(get_db),
    collapse_autosave: bool = True,
) -> DraftDetailOut:
    draft = _get_draft_or_404(db, client_id, draft_id)
    now = datetime.now(timezone.utc)

    if payload.title is not None:
        draft.title = payload.title
    if payload.writer_name is not None:
        draft.writer_name = payload.writer_name
    if payload.status is not None and payload.status != draft.status:
        old_status = draft.status
        draft.status = payload.status
        db.add(
            ActivityEvent(
                client_id=client_id,
                draft_id=draft.id,
                event_type="status_changed",
                event_metadata={"from": old_status, "to": payload.status},
            )
        )

    if payload.current_text is not None:
        draft.current_text = payload.current_text
        latest_version = (
            db.query(DraftVersion)
            .filter(DraftVersion.draft_id == draft.id)
            .order_by(DraftVersion.version_number.desc())
            .first()
        )

        collapsed = False
        if (
            collapse_autosave and payload.change_type == "manual_edit"
            and latest_version is not None
            and latest_version.change_type == "manual_edit"
        ):
            age_seconds = (now - _ensure_aware(latest_version.created_at)).total_seconds()
            if age_seconds < AUTOSAVE_COLLAPSE_SECONDS:
                latest_version.text = payload.current_text
                if payload.summary is not None:
                    latest_version.summary = payload.summary
                collapsed = True

        if not collapsed:
            next_num = (latest_version.version_number + 1) if latest_version else 1
            new_version = DraftVersion(
                draft_id=draft.id,
                client_id=client_id,
                version_number=next_num,
                text=payload.current_text,
                change_type=payload.change_type,
                summary=payload.summary,
            )
            db.add(new_version)

            if payload.change_type != "manual_edit":
                db.add(
                    ActivityEvent(
                        client_id=client_id,
                        draft_id=draft.id,
                        event_type=payload.change_type,
                        event_metadata={
                            "version_number": next_num,
                            "summary": payload.summary,
                        },
                    )
                )

    draft.updated_at = now
    db.commit()
    db.refresh(draft)
    return DraftDetailOut.model_validate(draft).model_copy(update={"latest_score":_current_score(db,draft)})


@router.post("/drafts/{draft_id}/review", response_model=ReviewOut, status_code=status.HTTP_201_CREATED)
def review_workspace_draft(
    client_id: str,
    draft_id: str,
    db: Session = Depends(get_db),
) -> ReviewOut:
    draft = _get_draft_or_404(db, client_id, draft_id)
    review, warnings, cached = create_review(db=db, client_id=client_id, draft=draft.current_text)
    review.draft_id = draft.id

    score = _compute_score(review.suggestions)
    if draft.status == "draft":
        draft.status = "in_review"
    draft.updated_at = datetime.now(timezone.utc)

    db.add(
        ActivityEvent(
            client_id=client_id,
            draft_id=draft.id,
            event_type="review_run",
            event_metadata={
                "review_id": review.id,
            },
        )
    )
    db.commit()
    db.refresh(review)

    return ReviewOut(
        id=review.id,
        draft_id=review.draft_id,
        client_id=review.client_id,
        original_draft=review.original_draft,
        final_draft=review.final_draft,
        status=review.status,
        created_at=review.created_at,
        finalized_at=review.finalized_at,
        warnings=warnings,
        suggestions=[SuggestionOut.model_validate(s) for s in review.suggestions],
    )


@router.get("/drafts/{draft_id}/versions", response_model=list[DraftVersionOut])
def list_draft_versions(
    client_id: str,
    draft_id: str,
    db: Session = Depends(get_db),
) -> list[DraftVersionOut]:
    _get_draft_or_404(db, client_id, draft_id)
    versions = (
        db.query(DraftVersion)
        .filter(DraftVersion.draft_id == draft_id, DraftVersion.client_id == client_id)
        .order_by(DraftVersion.version_number.asc())
        .all()
    )
    return [DraftVersionOut.model_validate(v) for v in versions]


@router.get("/drafts/{draft_id}/versions/{v}", response_model=DraftVersionOut)
def get_draft_version(
    client_id: str,
    draft_id: str,
    v: int,
    db: Session = Depends(get_db),
) -> DraftVersionOut:
    _get_draft_or_404(db, client_id, draft_id)
    version = (
        db.query(DraftVersion)
        .filter(
            DraftVersion.draft_id == draft_id,
            DraftVersion.client_id == client_id,
            DraftVersion.version_number == v,
        )
        .first()
    )
    if not version:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Version not found.")
    return DraftVersionOut.model_validate(version)


@router.post("/drafts/{draft_id}/versions/{v}/restore", response_model=DraftDetailOut)
def restore_draft_version(
    client_id: str,
    draft_id: str,
    v: int,
    db: Session = Depends(get_db),
) -> DraftDetailOut:
    draft = _get_draft_or_404(db, client_id, draft_id)
    target = (
        db.query(DraftVersion)
        .filter(
            DraftVersion.draft_id == draft_id,
            DraftVersion.client_id == client_id,
            DraftVersion.version_number == v,
        )
        .first()
    )
    if not target:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Version not found.")

    latest_num = (
        db.query(func.max(DraftVersion.version_number))
        .filter(DraftVersion.draft_id == draft.id)
        .scalar()
        or 0
    )
    next_num = latest_num + 1

    restored_version = DraftVersion(
        draft_id=draft.id,
        client_id=client_id,
        version_number=next_num,
        text=target.text,
        change_type="restore",
        summary=f"Restored from version {v}",
    )
    db.add(restored_version)

    draft.current_text = target.text
    draft.updated_at = datetime.now(timezone.utc)

    db.add(
        ActivityEvent(
            client_id=client_id,
            draft_id=draft.id,
            event_type="version_restored",
            event_metadata={"restored_from": v, "new_version": next_num},
        )
    )
    db.commit()
    db.refresh(draft)
    return DraftDetailOut.model_validate(draft).model_copy(update={"latest_score":_current_score(db,draft)})


@router.get("/drafts/{draft_id}/diff", response_model=DiffOut)
def diff_draft_versions(
    client_id: str,
    draft_id: str,
    version_from: int = Query(..., alias="from", ge=1),
    version_to: int = Query(..., alias="to", ge=1),
    db: Session = Depends(get_db),
) -> DiffOut:
    _get_draft_or_404(db, client_id, draft_id)

    ver_a = (
        db.query(DraftVersion)
        .filter(
            DraftVersion.draft_id == draft_id,
            DraftVersion.client_id == client_id,
            DraftVersion.version_number == version_from,
        )
        .first()
    )
    ver_b = (
        db.query(DraftVersion)
        .filter(
            DraftVersion.draft_id == draft_id,
            DraftVersion.client_id == client_id,
            DraftVersion.version_number == version_to,
        )
        .first()
    )
    if not ver_a or not ver_b:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Version not found.")

    diff_lines = list(
        difflib.unified_diff(
            ver_a.text.splitlines(),
            ver_b.text.splitlines(),
            fromfile=f"v{version_from}",
            tofile=f"v{version_to}",
            lineterm="",
        )
    )
    added_lines = sum(1 for line in diff_lines if line.startswith("+") and not line.startswith("+++"))
    removed_lines = sum(1 for line in diff_lines if line.startswith("-") and not line.startswith("---"))

    return DiffOut(
        draft_id=draft_id,
        version_a=version_from,
        version_b=version_to,
        unified_diff="\n".join(diff_lines),
        added_lines=added_lines,
        removed_lines=removed_lines,
    )


@router.get("/activity", response_model=list[ActivityEventOut])
def list_activity(
    client_id: str,
    draft_id: Optional[str] = Query(default=None),
    event_type: Optional[str] = Query(default=None, alias="type"),
    page: int = Query(default=1, ge=1),
    db: Session = Depends(get_db),
) -> list[ActivityEventOut]:
    _get_client_or_404(db, client_id)

    query = db.query(ActivityEvent).filter(ActivityEvent.client_id == client_id)
    if draft_id:
        query = query.filter(ActivityEvent.draft_id == draft_id)
    if event_type:
        query = query.filter(ActivityEvent.event_type == event_type)

    offset = (page - 1) * PAGE_SIZE
    rows = query.order_by(ActivityEvent.created_at.desc()).offset(offset).limit(PAGE_SIZE).all()
    return [ActivityEventOut.model_validate(e) for e in rows]


@router.post("/drafts/{draft_id}/archive", response_model=DraftOut)
def archive_draft(
    client_id: str,
    draft_id: str,
    db: Session = Depends(get_db),
) -> DraftOut:
    draft = _get_draft_or_404(db, client_id, draft_id)
    draft.status = "archived"
    draft.updated_at = datetime.now(timezone.utc)

    db.add(
        ActivityEvent(
            client_id=client_id,
            draft_id=draft.id,
            event_type="draft_archived",
            event_metadata={"title": draft.title},
        )
    )
    db.commit()
    db.refresh(draft)
    return DraftOut.model_validate(draft)


