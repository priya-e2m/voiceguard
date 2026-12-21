from datetime import datetime, timezone
from typing import Optional
from uuid import uuid4

from pgvector.sqlalchemy import Vector
from sqlalchemy import DateTime, ForeignKey, Index, Integer, JSON, String, Text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.config import get_settings
from app.database import Base

EMBEDDING_DIM = get_settings().embedding_dimension


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Client(Base):
    __tablename__ = "clients"

    id: Mapped[str] = mapped_column(UUID(as_uuid=False), primary_key=True, default=lambda: str(uuid4()))
    name: Mapped[str] = mapped_column(String(255), nullable=False, unique=True)
    industry: Mapped[str] = mapped_column(String(255), nullable=False)
    brand_voice: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    guides: Mapped[list["BrandGuide"]] = relationship(back_populates="client", cascade="all, delete-orphan")
    chunks: Mapped[list["GuideChunk"]] = relationship(back_populates="client", cascade="all, delete-orphan")
    rules: Mapped[list["Rule"]] = relationship(back_populates="client", cascade="all, delete-orphan")
    reviews: Mapped[list["Review"]] = relationship(back_populates="client", cascade="all, delete-orphan")


class BrandGuide(Base):
    __tablename__ = "brand_guides"

    id: Mapped[str] = mapped_column(UUID(as_uuid=False), primary_key=True, default=lambda: str(uuid4()))
    client_id: Mapped[str] = mapped_column(UUID(as_uuid=False), ForeignKey("clients.id", ondelete="CASCADE"), nullable=False, index=True)
    filename: Mapped[str] = mapped_column(String(255), nullable=False)
    raw_text: Mapped[str] = mapped_column(Text, nullable=False)
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="pending", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    client: Mapped["Client"] = relationship(back_populates="guides")
    chunks: Mapped[list["GuideChunk"]] = relationship(back_populates="guide", cascade="all, delete-orphan")
    rules: Mapped[list["Rule"]] = relationship(back_populates="guide", cascade="all, delete-orphan")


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
    embedding: Mapped[list[float]] = mapped_column(Vector(EMBEDDING_DIM), nullable=False)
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
    original_draft: Mapped[str] = mapped_column(Text, nullable=False)
    final_draft: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(32), default="pending", nullable=False)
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


class Rewrite(Base):
    __tablename__ = "rewrites"

    id: Mapped[str] = mapped_column(UUID(as_uuid=False), primary_key=True, default=lambda: str(uuid4()))
    review_id: Mapped[str] = mapped_column(UUID(as_uuid=False), ForeignKey("reviews.id", ondelete="CASCADE"), nullable=False, index=True)
    rewritten_text: Mapped[str] = mapped_column(Text, nullable=False)
    verification: Mapped[dict] = mapped_column(JSON, nullable=False)
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
