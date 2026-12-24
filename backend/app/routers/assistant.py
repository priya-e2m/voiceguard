"""Authenticated and client-scoped Brand Assistant endpoints."""
from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.auth.jwt import CurrentUser, get_current_user, get_owned_client
from app.database import get_db
from app.models import ChatMessage, ChatSession, Client, Draft
from app.schemas import DraftCreate, DraftUpdate
from app.services.brand_assistant import get_cached_for_session, process_message
from app.services.workspace_service import create_draft, update_draft

router = APIRouter(prefix="/clients/{client_id}/chat", tags=["brand-assistant"])


class SessionCreate(BaseModel):
    title: str | None = Field(default=None, max_length=255)


class AssistantMessageCreate(BaseModel):
    content: str = Field(min_length=1, max_length=4000)
    channel: Literal["social", "email", "push", "web", "other"] | None = None


class UseInDraftRequest(BaseModel):
    draft_id: str | None = None
    new_title: str | None = Field(default=None, max_length=255)


class FeedbackRequest(BaseModel):
    feedback: Literal["up", "down"] | None


class ChatSessionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    client_id: str
    title: str
    created_at: datetime
    updated_at: datetime


class ChatMessageOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    session_id: str
    client_id: str
    role: Literal["user", "assistant"]
    content: str
    verification: dict | None = None
    rules_applied: list[dict] = Field(default_factory=list)
    model: str | None = None
    attempts: int = 0
    token_counts: dict = Field(default_factory=dict)
    feedback: Literal["up", "down"] | None = None
    created_at: datetime


def _owned_session(db: Session, client_id: str, session_id: str, user: CurrentUser) -> ChatSession:
    row = db.query(ChatSession).filter(
        ChatSession.id == session_id, ChatSession.client_id == client_id, ChatSession.owner_id == user.id
    ).first()
    if not row:
        raise HTTPException(404, "Chat session not found.")
    return row


@router.get("/sessions", response_model=list[ChatSessionOut])
def list_sessions(client_id: str, db: Session = Depends(get_db), user: CurrentUser = Depends(get_current_user),
                  limit: int = Query(default=30, ge=1, le=100), offset: int = Query(default=0, ge=0)):
    get_owned_client(client_id, user, db)
    return db.query(ChatSession).filter(
        ChatSession.client_id == client_id, ChatSession.owner_id == user.id
    ).order_by(ChatSession.updated_at.desc()).offset(offset).limit(limit).all()


@router.post("/sessions", response_model=ChatSessionOut, status_code=status.HTTP_201_CREATED)
def create_session(client_id: str, payload: SessionCreate, db: Session = Depends(get_db),
                   user: CurrentUser = Depends(get_current_user)):
    get_owned_client(client_id, user, db)
    row = ChatSession(client_id=client_id, owner_id=user.id, title=(payload.title or "New chat").strip() or "New chat")
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


@router.get("/sessions/{session_id}/messages", response_model=list[ChatMessageOut])
def list_messages(client_id: str, session_id: str, db: Session = Depends(get_db), user: CurrentUser = Depends(get_current_user),
                  limit: int = Query(default=50, ge=1, le=100), offset: int = Query(default=0, ge=0)):
    _owned_session(db, client_id, session_id, user)
    return db.query(ChatMessage).filter(
        ChatMessage.session_id == session_id, ChatMessage.client_id == client_id, ChatMessage.owner_id == user.id
    ).order_by(ChatMessage.created_at.asc()).offset(offset).limit(limit).all()


@router.get("/sessions/{session_id}/progress")
def get_progress(client_id: str, session_id: str, db: Session = Depends(get_db), user: CurrentUser = Depends(get_current_user)):
    row = _owned_session(db, client_id, session_id, user)
    return row.progress or {"active": False}


@router.post("/sessions/{session_id}/messages", response_model=ChatMessageOut, status_code=status.HTTP_201_CREATED)
def send_message(client_id: str, session_id: str, payload: AssistantMessageCreate,
                 db: Session = Depends(get_db), user: CurrentUser = Depends(get_current_user)):
    client = get_owned_client(client_id, user, db)
    session = _owned_session(db, client_id, session_id, user)
    content = payload.content.strip()
    if not content:
        raise HTTPException(422, "Message cannot be blank.")
    count = db.query(ChatMessage).filter(ChatMessage.session_id == session_id, ChatMessage.client_id == client_id).count()
    if count >= 40:
        raise HTTPException(409, "This chat has reached its 40-message limit. Start a new chat to continue.")
    key, cached = get_cached_for_session(db, client_id, session_id, content)
    first_message = count == 0
    user_message = ChatMessage(session_id=session_id, client_id=client_id, owner_id=user.id,
                               role="user", content=content, rules_applied=[], token_counts={})
    db.add(user_message)
    if first_message:
        session.title = content[:72].strip() or "New chat"
    session.updated_at = datetime.now(timezone.utc)
    session.progress = {"active": True, "step": "reading_guide", "message_id": user_message.id}
    db.commit()
    db.refresh(session)
    if cached:
        assistant_message = ChatMessage(session_id=session_id, client_id=client_id, owner_id=user.id, role="assistant",
            content=cached["content"], verification=cached["verification"], rules_applied=cached.get("rules_applied", []),
            model=cached.get("model"), attempts=cached.get("attempts", 1), token_counts=cached.get("token_counts", {}))
        session.progress = {"active": False, "step": "verified"}
        session.updated_at = datetime.now(timezone.utc)
        db.add(assistant_message)
        db.commit()
        db.refresh(assistant_message)
        return assistant_message

    step_started = datetime.now(timezone.utc)
    labels = {"reading_guide": "Reading brand guide", "drafting": "Drafting", "checking_hard_rules": "Checking hard rules",
              "checking_tone": "Checking tone", "revising": "Revising", "verified": "Verified"}

    def set_progress(step: str) -> None:
        nonlocal step_started
        now = datetime.now(timezone.utc)
        elapsed_ms = round((now - step_started).total_seconds() * 1000, 2)
        if step != "reading_guide":
            import logging
            logging.getLogger("voiceguard.assistant").info("assistant_step client_id=%s session_id=%s step=%s latency_ms=%s",
                                                            client_id, session_id, step, elapsed_ms)
        step_started = now
        session.progress = {"active": step != "verified", "step": step, "label": labels.get(step, step)}
        db.commit()

    try:
        return process_message(db, client, session, user.id, content, payload.channel, set_progress, response_cache_key=key)
    except HTTPException as exc:
        session.progress = {"active": False, "step": "error", "error": "AI is busy. Please retry."}
        db.commit()
        raise exc
    except Exception:
        session.progress = {"active": False, "step": "error", "error": "The assistant could not finish this request."}
        db.commit()
        raise HTTPException(503, detail={"error": "assistant_unavailable", "message": "AI is busy, try again in a few seconds."}, headers={"Retry-After": "5"}) from None


@router.delete("/sessions/{session_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_session(client_id: str, session_id: str, db: Session = Depends(get_db), user: CurrentUser = Depends(get_current_user)):
    session = _owned_session(db, client_id, session_id, user)
    db.delete(session)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/messages/{message_id}/use-in-draft")
def use_in_draft(client_id: str, message_id: str, payload: UseInDraftRequest,
                 db: Session = Depends(get_db), user: CurrentUser = Depends(get_current_user)):
    get_owned_client(client_id, user, db)
    message = db.query(ChatMessage).filter(
        ChatMessage.id == message_id, ChatMessage.client_id == client_id,
        ChatMessage.owner_id == user.id, ChatMessage.role == "assistant"
    ).first()
    if not message:
        raise HTTPException(404, "Assistant message not found.")
    if payload.draft_id:
        draft = db.query(Draft).filter(Draft.id == payload.draft_id, Draft.client_id == client_id).first()
        if not draft:
            raise HTTPException(404, "Draft not found.")
        updated = update_draft(db, client_id, draft.id, DraftUpdate(current_text=message.content,
            change_type="assistant_generated", summary="Used Brand Assistant answer"))
        if not updated:
            raise HTTPException(404, "Draft not found.")
        return {"draft_id": updated.id, "title": updated.title, "created": False}
    title = (payload.new_title or "Assistant draft").strip() or "Assistant draft"
    draft = create_draft(db, client_id, DraftCreate(title=title, current_text=message.content))
    # Keep draft history descriptive without introducing another version.
    if draft.versions:
        draft.versions[-1].change_type = "assistant_generated"
        draft.versions[-1].summary = "Created from Brand Assistant"
        db.commit()
    return {"draft_id": draft.id, "title": draft.title, "created": True}


@router.patch("/messages/{message_id}/feedback", response_model=ChatMessageOut)
def set_feedback(client_id: str, message_id: str, payload: FeedbackRequest,
                 db: Session = Depends(get_db), user: CurrentUser = Depends(get_current_user)):
    get_owned_client(client_id, user, db)
    message = db.query(ChatMessage).filter(
        ChatMessage.id == message_id, ChatMessage.client_id == client_id,
        ChatMessage.owner_id == user.id, ChatMessage.role == "assistant"
    ).first()
    if not message:
        raise HTTPException(404, "Assistant message not found.")
    message.feedback = payload.feedback
    db.commit()
    db.refresh(message)
    return message
