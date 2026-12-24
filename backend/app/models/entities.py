from datetime import datetime, timezone
from typing import Optional
from uuid import uuid4

from pgvector.sqlalchemy import Vector
from sqlalchemy import Boolean, DateTime, ForeignKey, Index, Integer, JSON, String, Text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.config import get_settings
from app.database import Base

EMBEDDING_DIM = get_settings().embedding_dimension


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Client(Base):
    __tablename__ = "clients"
    # The migration owns the cross-schema FK to auth.users.
    owner_id = mapped_column(UUID(as_uuid=False), nullable=False, index=True)
    archived = mapped_column(Boolean,default=False,nullable=False)
    max_length = mapped_column(Integer,nullable=True)

    id: Mapped[str] = mapped_column(UUID(as_uuid=False), primary_key=True, default=lambda: str(uuid4()))
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    industry: Mapped[str] = mapped_column(String(255), nullable=False)
    brand_voice: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    drafts: Mapped[list["Draft"]] = relationship(back_populates="client", cascade="all, delete-orphan")
    guides: Mapped[list["BrandGuide"]] = relationship(back_populates="client", cascade="all, delete-orphan")
    chunks: Mapped[list["GuideChunk"]] = relationship(back_populates="client", cascade="all, delete-orphan")
    rules: Mapped[list["Rule"]] = relationship(back_populates="client", cascade="all, delete-orphan")
    reviews: Mapped[list["Review"]] = relationship(back_populates="client", cascade="all, delete-orphan")
    chat_sessions: Mapped[list["ChatSession"]] = relationship(back_populates="client", cascade="all, delete-orphan")


class Draft(Base):
    __tablename__ = "drafts"
    __table_args__ = (
        Index("ix_drafts_client_id_updated_at", "client_id", "updated_at"),
    )

    id: Mapped[str] = mapped_column(UUID(as_uuid=False), primary_key=True, default=lambda: str(uuid4()))
    client_id: Mapped[str] = mapped_column(UUID(as_uuid=False), ForeignKey("clients.id", ondelete="CASCADE"), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    current_text: Mapped[str] = mapped_column(Text, nullable=False, default="")
    status: Mapped[str] = mapped_column(String(32), default="draft", nullable=False)
    writer_name: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    latest_score: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    client: Mapped["Client"] = relationship(back_populates="drafts")
    versions: Mapped[list["DraftVersion"]] = relationship(
        back_populates="draft",
        cascade="all, delete-orphan",
        order_by="DraftVersion.version_number",
    )
    activity_events: Mapped[list["ActivityEvent"]] = relationship(
        back_populates="draft",
        cascade="all, delete-orphan",
    )


class DraftVersion(Base):
    __tablename__ = "draft_versions"
    __table_args__ = (
        Index("ix_draft_versions_draft_id_version_number", "draft_id", "version_number"),
    )

    id: Mapped[str] = mapped_column(UUID(as_uuid=False), primary_key=True, default=lambda: str(uuid4()))
    draft_id: Mapped[str] = mapped_column(UUID(as_uuid=False), ForeignKey("drafts.id", ondelete="CASCADE"), nullable=False)
    client_id: Mapped[str] = mapped_column(UUID(as_uuid=False), ForeignKey("clients.id", ondelete="CASCADE"), nullable=False, index=True)
    version_number: Mapped[int] = mapped_column(Integer, nullable=False)
    text: Mapped[str] = mapped_column(Text, nullable=False)
    change_type: Mapped[str] = mapped_column(String(32), nullable=False)
    summary: Mapped[Optional[str]] = mapped_column(String(512), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    draft: Mapped["Draft"] = relationship(back_populates="versions")


class ActivityEvent(Base):
    __tablename__ = "activity_events"

    id: Mapped[str] = mapped_column(UUID(as_uuid=False), primary_key=True, default=lambda: str(uuid4()))
    client_id: Mapped[str] = mapped_column(UUID(as_uuid=False), ForeignKey("clients.id", ondelete="CASCADE"), nullable=False, index=True)
    draft_id: Mapped[Optional[str]] = mapped_column(UUID(as_uuid=False), ForeignKey("drafts.id", ondelete="CASCADE"), nullable=True, index=True)
    event_type: Mapped[str] = mapped_column(String(64), nullable=False)
    event_metadata: Mapped[dict] = mapped_column("metadata", JSON, nullable=False, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    draft: Mapped[Optional["Draft"]] = relationship(back_populates="activity_events")


class BrandGuide(Base):
    __tablename__ = "brand_guides"

    id: Mapped[str] = mapped_column(UUID(as_uuid=False), primary_key=True, default=lambda: str(uuid4()))
    client_id: Mapped[str] = mapped_column(UUID(as_uuid=False), ForeignKey("clients.id", ondelete="CASCADE"), nullable=False, index=True)
    filename: Mapped[str] = mapped_column(String(255), nullable=False)
    embedding_model: Mapped[str | None] = mapped_column(String(128), nullable=True)
    embedding_dim: Mapped[int | None] = mapped_column(Integer, nullable=True)
    raw_text: Mapped[str] = mapped_column(Text, nullable=False)
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="pending", nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)




    client: Mapped["Client"] = relationship(back_populates="guides")
    chunks: Mapped[list["GuideChunk"]] = relationship(back_populates="guide", cascade="all, delete-orphan")
    rules: Mapped[list["Rule"]] = relationship(back_populates="guide", cascade="all, delete-orphan")
    ingestion_jobs: Mapped[list["IngestionJob"]] = relationship(back_populates="guide", cascade="all, delete-orphan")


class GuideChunk(Base):
    __tablename__ = "guide_chunks"
    __table_args__ = (
        Index("ix_guide_chunks_client_id", "client_id"),
        Index(
            "ix_guide_chunks_embedding_hnsw",
            "embedding",
            postgresql_using="hnsw",
            postgresql_with={"m": 16, "ef_construction": 64},
            postgresql_ops={"embedding": "vector_cosine_ops"},
        ),
    )

    id: Mapped[str] = mapped_column(UUID(as_uuid=False), primary_key=True, default=lambda: str(uuid4()))
    client_id: Mapped[str] = mapped_column(UUID(as_uuid=False), ForeignKey("clients.id", ondelete="CASCADE"), nullable=False)
    guide_id: Mapped[str] = mapped_column(UUID(as_uuid=False), ForeignKey("brand_guides.id", ondelete="CASCADE"), nullable=False)
    section: Mapped[str] = mapped_column(String(255), default="General", nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    embedding: Mapped[list[float]] = mapped_column(Vector(768), nullable=False)
    embedding_status: Mapped[str] = mapped_column(String(32), default="pending", nullable=False)
    token_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)




    client: Mapped["Client"] = relationship(back_populates="chunks")
    guide: Mapped["BrandGuide"] = relationship(back_populates="chunks")


class Rule(Base):
    __tablename__ = "rules"

    id: Mapped[str] = mapped_column(UUID(as_uuid=False), primary_key=True, default=lambda: str(uuid4()))
    client_id: Mapped[str] = mapped_column(UUID(as_uuid=False), ForeignKey("clients.id", ondelete="CASCADE"), nullable=False, index=True)
    guide_id: Mapped[str] = mapped_column(UUID(as_uuid=False), ForeignKey("brand_guides.id", ondelete="CASCADE"), nullable=False)
    rule_type: Mapped[str] = mapped_column(String(64), nullable=False)
    pattern: Mapped[str] = mapped_column(String(512), nullable=False)
    replacement: Mapped[Optional[str]] = mapped_column(String(512), nullable=True)
    original_quote: Mapped[str] = mapped_column(Text, nullable=False)
    severity: Mapped[str] = mapped_column(String(32), default="warning", nullable=False)

    client: Mapped["Client"] = relationship(back_populates="rules")
    guide: Mapped["BrandGuide"] = relationship(back_populates="rules")


class Review(Base):
    __tablename__ = "reviews"

    id: Mapped[str] = mapped_column(UUID(as_uuid=False), primary_key=True, default=lambda: str(uuid4()))
    client_id: Mapped[str] = mapped_column(UUID(as_uuid=False), ForeignKey("clients.id", ondelete="CASCADE"), nullable=False, index=True)
    draft_id: Mapped[Optional[str]] = mapped_column(UUID(as_uuid=False), ForeignKey("drafts.id", ondelete="SET NULL"), nullable=True, index=True)
    version_id: Mapped[Optional[str]] = mapped_column(UUID(as_uuid=False), ForeignKey("draft_versions.id", ondelete="SET NULL"), nullable=True)
    original_draft: Mapped[str] = mapped_column(Text, nullable=False)
    final_draft: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(32), default="pending", nullable=False)
    warnings: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)



    finalized_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    client: Mapped["Client"] = relationship(back_populates="reviews")
    suggestions: Mapped[list["Suggestion"]] = relationship(
        back_populates="review",
        cascade="all, delete-orphan",
        order_by="Suggestion.start_offset",
    )


class Suggestion(Base):
    __tablename__ = "suggestions"

    id: Mapped[str] = mapped_column(UUID(as_uuid=False), primary_key=True, default=lambda: str(uuid4()))
    review_id: Mapped[str] = mapped_column(UUID(as_uuid=False), ForeignKey("reviews.id", ondelete="CASCADE"), nullable=False, index=True)
    rule_id: Mapped[Optional[str]] = mapped_column(UUID(as_uuid=False), ForeignKey("rules.id", ondelete="SET NULL"), nullable=True)
    source: Mapped[str] = mapped_column(String(16), nullable=False)
    issue_type: Mapped[str] = mapped_column(String(64), nullable=False)
    start_offset: Mapped[int] = mapped_column(Integer, nullable=False)
    end_offset: Mapped[int] = mapped_column(Integer, nullable=False)
    original_text: Mapped[str] = mapped_column(Text, nullable=False)
    rule_quote: Mapped[str] = mapped_column(Text, nullable=False)
    explanation: Mapped[str] = mapped_column(Text, nullable=False)
    suggested_fix: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="pending", nullable=False)

    review: Mapped["Review"] = relationship(back_populates="suggestions")


class ChatSession(Base):
    __tablename__ = "chat_sessions"
    __table_args__ = (Index("ix_chat_sessions_client_updated", "client_id", "updated_at"),)

    id: Mapped[str] = mapped_column(UUID(as_uuid=False), primary_key=True, default=lambda: str(uuid4()))
    client_id: Mapped[str] = mapped_column(UUID(as_uuid=False), ForeignKey("clients.id", ondelete="CASCADE"), nullable=False)
    # Supabase owns the auth schema, so auth.users is intentionally not part of
    # SQLAlchemy's metadata. The database FK is created by migration 0014.
    owner_id: Mapped[str] = mapped_column(UUID(as_uuid=False), nullable=False)
    title: Mapped[str] = mapped_column(String(255), nullable=False, default="New chat")
    progress: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    client: Mapped["Client"] = relationship(back_populates="chat_sessions")
    messages: Mapped[list["ChatMessage"]] = relationship(back_populates="session", cascade="all, delete-orphan", order_by="ChatMessage.created_at")


class ChatMessage(Base):
    __tablename__ = "chat_messages"
    __table_args__ = (Index("ix_chat_messages_session_created", "session_id", "created_at"),)

    id: Mapped[str] = mapped_column(UUID(as_uuid=False), primary_key=True, default=lambda: str(uuid4()))
    session_id: Mapped[str] = mapped_column(UUID(as_uuid=False), ForeignKey("chat_sessions.id", ondelete="CASCADE"), nullable=False)
    client_id: Mapped[str] = mapped_column(UUID(as_uuid=False), ForeignKey("clients.id", ondelete="CASCADE"), nullable=False)
    # Keep the DB-level auth.users FK in migration 0014; do not register it in
    # this metadata because the Supabase auth schema is external to the app.
    owner_id: Mapped[str] = mapped_column(UUID(as_uuid=False), nullable=False)
    role: Mapped[str] = mapped_column(String(16), nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    verification: Mapped[Optional[dict]] = mapped_column(JSON, nullable=True)
    rules_applied: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    model: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    token_counts: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    feedback: Mapped[Optional[str]] = mapped_column(String(16), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    session: Mapped["ChatSession"] = relationship(back_populates="messages")


class Rewrite(Base):
    __tablename__ = "rewrites"

    id: Mapped[str] = mapped_column(UUID(as_uuid=False), primary_key=True, default=lambda: str(uuid4()))
    review_id: Mapped[str] = mapped_column(UUID(as_uuid=False), ForeignKey("reviews.id", ondelete="CASCADE"), nullable=False, index=True)
    draft_id: Mapped[Optional[str]] = mapped_column(UUID(as_uuid=False), ForeignKey("drafts.id", ondelete="SET NULL"), nullable=True, index=True)
    rewritten_text: Mapped[str] = mapped_column(Text, nullable=False)
    verification: Mapped[dict] = mapped_column(JSON, nullable=False)
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class IngestionJob(Base):
    __tablename__ = "ingestion_jobs"

    id: Mapped[str] = mapped_column(UUID(as_uuid=False), primary_key=True, default=lambda: str(uuid4()))
    client_id: Mapped[str] = mapped_column(UUID(as_uuid=False), ForeignKey("clients.id", ondelete="CASCADE"), nullable=False, index=True)
    guide_id: Mapped[str] = mapped_column(UUID(as_uuid=False), ForeignKey("brand_guides.id", ondelete="CASCADE"), nullable=False, index=True)
    status: Mapped[str] = mapped_column(String(32), default="processing", nullable=False)
    overall_progress: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    finished_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    error: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    guide: Mapped["BrandGuide"] = relationship(back_populates="ingestion_jobs")
    steps: Mapped[list["IngestionStep"]] = relationship(
        back_populates="job",
        cascade="all, delete-orphan",
        order_by="IngestionStep.id",
    )


class IngestionStep(Base):
    __tablename__ = "ingestion_steps"

    id: Mapped[str] = mapped_column(UUID(as_uuid=False), primary_key=True, default=lambda: str(uuid4()))
    job_id: Mapped[str] = mapped_column(UUID(as_uuid=False), ForeignKey("ingestion_jobs.id", ondelete="CASCADE"), nullable=False, index=True)
    step_key: Mapped[str] = mapped_column(String(64), nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="waiting", nullable=False)
    metrics: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    started_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    finished_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    error: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    job: Mapped["IngestionJob"] = relationship(back_populates="steps")






