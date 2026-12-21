"""Add rewrites table

Revision ID: 0002_add_rewrites
Revises: 0001_initial
Create Date: 2026-12-21
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0002_add_rewrites"
down_revision: Union[str, None] = "0001_initial"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "rewrites",
        sa.Column("id", postgresql.UUID(as_uuid=False), primary_key=True),
        sa.Column("review_id", postgresql.UUID(as_uuid=False), sa.ForeignKey("reviews.id", ondelete="CASCADE"), nullable=False),
        sa.Column("rewritten_text", sa.Text(), nullable=False),
        sa.Column("verification", sa.JSON(), nullable=False),
        sa.Column("attempts", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_rewrites_review_id", "rewrites", ["review_id"])


def downgrade() -> None:
    op.drop_table("rewrites")
