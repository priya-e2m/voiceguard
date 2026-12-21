from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Suggestion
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
    db.commit()
    db.refresh(suggestion)
    return suggestion
