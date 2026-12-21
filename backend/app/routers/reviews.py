from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Client, Review
from app.schemas import ReviewCreate, ReviewFinalize, ReviewOut, SuggestionOut
from app.services.review_service import create_review

router = APIRouter(prefix="/reviews", tags=["reviews"])


def _to_review_out(review: Review, warnings: list[str] | None = None) -> ReviewOut:
    return ReviewOut(
        id=review.id,
        client_id=review.client_id,
        original_draft=review.original_draft,
        final_draft=review.final_draft,
        status=review.status,
        created_at=review.created_at,
        finalized_at=review.finalized_at,
        warnings=warnings or [],
        suggestions=[SuggestionOut.model_validate(s) for s in review.suggestions],
    )


@router.post("", response_model=ReviewOut, status_code=status.HTTP_201_CREATED)
def review_draft(payload: ReviewCreate, db: Session = Depends(get_db)) -> ReviewOut:
    client = db.query(Client).filter(Client.id == payload.client_id).first()
    if not client:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Client not found.")

    review, warnings = create_review(db=db, client_id=payload.client_id, draft=payload.draft)
    return _to_review_out(review, warnings=warnings)


@router.get("", response_model=list[ReviewOut])
def list_reviews(
    client_id: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
) -> list[ReviewOut]:
    query = db.query(Review)
    if client_id:
        query = query.filter(Review.client_id == client_id)
    rows = query.order_by(Review.created_at.desc()).all()
    return [_to_review_out(r) for r in rows]


@router.get("/{review_id}", response_model=ReviewOut)
def get_review(review_id: str, db: Session = Depends(get_db)) -> ReviewOut:
    review = db.query(Review).filter(Review.id == review_id).first()
    if not review:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Review not found.")
    return _to_review_out(review)


@router.patch("/{review_id}/finalize", response_model=ReviewOut)
def finalize_review(
    review_id: str,
    payload: ReviewFinalize,
    db: Session = Depends(get_db),
) -> ReviewOut:
    review = db.query(Review).filter(Review.id == review_id).first()
    if not review:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Review not found.")

    review.final_draft = payload.final_draft
    review.status = "finalized"
    review.finalized_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(review)
    return _to_review_out(review)
