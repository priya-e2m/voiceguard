"""Initial schema with pgvector extension

Revision ID: 0001_initial
Revises:
Create Date: 2026-12-21
"""
from typing import Sequence, Union

from alembic import op
import pgvector.sqlalchemy
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0001_initial"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS vector")

    op.create_table(
        "clients",
        sa.Column("id", postgresql.UUID(as_uuid=False), primary_key=True),
        sa.Column("name", sa.String(255), nullable=False, unique=True),
        sa.Column("industry", sa.String(255), nullable=False),
        sa.Column("brand_voice", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )

    op.create_table(
        "brand_guides",
        sa.Column("id", postgresql.UUID(as_uuid=False), primary_key=True),
        sa.Column("client_id", postgresql.UUID(as_uuid=False), sa.ForeignKey("clients.id", ondelete="CASCADE"), nullable=False),
        sa.Column("filename", sa.String(255), nullable=False),
        sa.Column("raw_text", sa.Text(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("status", sa.String(32), nullable=False, server_default="pending"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_brand_guides_client_id", "brand_guides", ["client_id"])

    op.create_table(
        "guide_chunks",
        sa.Column("id", postgresql.UUID(as_uuid=False), primary_key=True),
        sa.Column("client_id", postgresql.UUID(as_uuid=False), sa.ForeignKey("clients.id", ondelete="CASCADE"), nullable=False),
        sa.Column("guide_id", postgresql.UUID(as_uuid=False), sa.ForeignKey("brand_guides.id", ondelete="CASCADE"), nullable=False),
        sa.Column("section", sa.String(255), nullable=False, server_default="General"),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("embedding", pgvector.sqlalchemy.Vector(768), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_guide_chunks_client_id", "guide_chunks", ["client_id"])
    op.execute(
        "CREATE INDEX ix_guide_chunks_embedding_hnsw ON guide_chunks "
        "USING hnsw (embedding vector_cosine_ops) WITH (m = 16, ef_construction = 64)"
    )

    op.create_table(
        "rules",
        sa.Column("id", postgresql.UUID(as_uuid=False), primary_key=True),
        sa.Column("client_id", postgresql.UUID(as_uuid=False), sa.ForeignKey("clients.id", ondelete="CASCADE"), nullable=False),
        sa.Column("guide_id", postgresql.UUID(as_uuid=False), sa.ForeignKey("brand_guides.id", ondelete="CASCADE"), nullable=False),
        sa.Column("rule_type", sa.String(64), nullable=False),
        sa.Column("pattern", sa.String(512), nullable=False),
        sa.Column("replacement", sa.String(512), nullable=True),
        sa.Column("original_quote", sa.Text(), nullable=False),
        sa.Column("severity", sa.String(32), nullable=False, server_default="warning"),
    )
    op.create_index("ix_rules_client_id", "rules", ["client_id"])

    op.create_table(
        "reviews",
        sa.Column("id", postgresql.UUID(as_uuid=False), primary_key=True),
        sa.Column("client_id", postgresql.UUID(as_uuid=False), sa.ForeignKey("clients.id", ondelete="CASCADE"), nullable=False),
        sa.Column("original_draft", sa.Text(), nullable=False),
        sa.Column("final_draft", sa.Text(), nullable=True),
        sa.Column("status", sa.String(32), nullable=False, server_default="pending"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("finalized_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_reviews_client_id", "reviews", ["client_id"])

    op.create_table(
        "suggestions",
        sa.Column("id", postgresql.UUID(as_uuid=False), primary_key=True),
        sa.Column("review_id", postgresql.UUID(as_uuid=False), sa.ForeignKey("reviews.id", ondelete="CASCADE"), nullable=False),
        sa.Column("rule_id", postgresql.UUID(as_uuid=False), sa.ForeignKey("rules.id", ondelete="SET NULL"), nullable=True),
        sa.Column("source", sa.String(16), nullable=False),
        sa.Column("issue_type", sa.String(64), nullable=False),
        sa.Column("start_offset", sa.Integer(), nullable=False),
        sa.Column("end_offset", sa.Integer(), nullable=False),
        sa.Column("original_text", sa.Text(), nullable=False),
        sa.Column("rule_quote", sa.Text(), nullable=False),
        sa.Column("explanation", sa.Text(), nullable=False),
        sa.Column("suggested_fix", sa.Text(), nullable=False),
        sa.Column("status", sa.String(32), nullable=False, server_default="pending"),
    )
    op.create_index("ix_suggestions_review_id", "suggestions", ["review_id"])


def downgrade() -> None:
    op.drop_table("suggestions")
    op.drop_table("reviews")
    op.drop_table("rules")
    op.drop_table("guide_chunks")
    op.drop_table("brand_guides")
    op.drop_table("clients")
