from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.models import Client, Review
from app.schemas import ReviewCreate, ReviewFinalize, ReviewOut, SuggestionOut
from app.services.review_service import create_review

router = APIRouter(prefix="/reviews", tags=["reviews"])


def _to_review_out(
    review: Review,
    warnings: list[str] | None = None,
    cached: bool = False,
) -> ReviewOut:
    return ReviewOut(
        draft_id=review.draft_id,
        id=review.id,
        client_id=review.client_id,
        original_draft=review.original_draft,
        final_draft=review.final_draft,
        status=review.status,
        created_at=review.created_at,
        finalized_at=review.finalized_at,
        warnings=warnings if warnings is not None else (review.warnings or []),
        suggestions=[SuggestionOut.model_validate(s) for s in review.suggestions],
        cached=cached,
    )


@router.post(
    "",
    response_model=ReviewOut,
    status_code=status.HTTP_201_CREATED,
)
def review_draft(payload: ReviewCreate, db: Session = Depends(get_db)) -> ReviewOut:
    client = db.query(Client).filter(Client.id == payload.client_id).first()
    if not client:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Client not found.")

    review, warnings, cached = create_review(db=db, client_id=payload.client_id, draft=payload.draft)
    return _to_review_out(review, warnings=warnings, cached=cached)


@router.get("", response_model=list[ReviewOut])
def list_reviews(
    client_id: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
) -> list[ReviewOut]:
    # Load all suggestions in one follow-up query instead of issuing one query
    # per review while serializing the history response.
    query = db.query(Review).options(selectinload(Review.suggestions))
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
from fastapi import Depends, HTTPException
from google import genai
from app.config import get_settings
from app.models import BrandGuide, Rule
from app.schemas import RewriteResponse, RewriteChange, RewriteVerification
from app.services.hard_rules import check_hard_rules

@router.post("/{review_id}/rewrite", response_model=RewriteResponse)
def rewrite_review(review_id: str, payload: ReviewFinalize, db: Session = Depends(get_db)):
    review = db.query(Review).filter(Review.id == review_id).first()
    if not review:
        raise HTTPException(404, "Review not found")
    guide = db.query(BrandGuide).filter(BrandGuide.client_id == review.client_id, BrandGuide.is_active == True).first()
    if not guide:
        raise HTTPException(409, "No active guide")
    settings = get_settings()
    if not settings.gemini_api_key:
        raise HTTPException(503, "Gemini is not configured")
    rules = db.query(Rule).filter(Rule.client_id == review.client_id, Rule.guide_id == guide.id).all()
    try:
        from app.rate_limit import gemini_guard
        gemini_guard()
        client = genai.Client(api_key=settings.gemini_api_key)
        result = client.models.generate_content(model=settings.llm_model, contents=
            "Rewrite the draft to follow the brand guide. Return only the revised draft.\nGUIDE:\n"
            + guide.raw_text + "\nDRAFT:\n" + payload.final_draft)
        rewritten = (result.text or "").strip()
        if not rewritten:
            raise ValueError("Empty rewrite")
        hard = check_hard_rules(rewritten, rules)
        from app.services.ai_reviewer import run_ai_review
        issues, warnings = run_ai_review(rewritten, [guide.raw_text], guide.raw_text)
        return RewriteResponse(rewritten_text=rewritten, changes=[],
            verification=RewriteVerification(hard_violations=len(hard), ai_issues=len(issues),
                attempts=1, status="partial" if hard or issues or warnings else "verified",
                score=max(0, 100-12*(len(hard)+len(issues)))))
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(502, "Gemini rewrite unavailable") from exc

