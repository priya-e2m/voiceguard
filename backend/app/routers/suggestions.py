from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Suggestion, Draft, Review, ActivityEvent
from app.schemas import SuggestionOut, SuggestionStatusUpdate

router = APIRouter(prefix="/suggestions", tags=["suggestions"])


@router.patch("/{suggestion_id}", response_model=SuggestionOut)
def update_suggestion_status(
    suggestion_id: str,
    payload: SuggestionStatusUpdate,
    db: Session = Depends(get_db),
) -> Suggestion:
    suggestion = db.query(Suggestion).filter(Suggestion.id == suggestion_id).first()
    if not suggestion:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Suggestion not found.")

    suggestion.status = payload.status
    review=db.get(Review,suggestion.review_id)
    if review and review.draft_id:
        draft=db.query(Draft).filter(Draft.id==review.draft_id,Draft.client_id==review.client_id).first()
        if draft:
            db.flush()
            db.add(ActivityEvent(client_id=review.client_id,draft_id=draft.id,
                event_type="suggestion_"+payload.status,event_metadata={"suggestion_id":suggestion.id}))
    db.commit()
    db.refresh(suggestion)
    return suggestion
