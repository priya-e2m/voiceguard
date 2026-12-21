"""Add client workspaces

Revision ID: 0003_add_client_workspaces
Revises: 0002_add_rewrites
Create Date: 2026-12-21
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0003_add_client_workspaces"
down_revision: Union[str, None] = "0002_add_rewrites"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "drafts",
        sa.Column("id", postgresql.UUID(as_uuid=False), primary_key=True),
        sa.Column("client_id", postgresql.UUID(as_uuid=False), sa.ForeignKey("clients.id", ondelete="CASCADE"), nullable=False),
        sa.Column("title", sa.String(255), nullable=False),
        sa.Column("current_text", sa.Text(), nullable=False, server_default=""),
        sa.Column("status", sa.String(32), nullable=False, server_default="draft"),
        sa.Column("writer_name", sa.String(255), nullable=True),
        sa.Column("latest_score", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_drafts_client_id", "drafts", ["client_id"])
    op.create_index("ix_drafts_client_id_updated_at", "drafts", ["client_id", "updated_at"])

    op.create_table(
        "draft_versions",
        sa.Column("id", postgresql.UUID(as_uuid=False), primary_key=True),
        sa.Column("draft_id", postgresql.UUID(as_uuid=False), sa.ForeignKey("drafts.id", ondelete="CASCADE"), nullable=False),
        sa.Column("client_id", postgresql.UUID(as_uuid=False), sa.ForeignKey("clients.id", ondelete="CASCADE"), nullable=False),
        sa.Column("version_number", sa.Integer(), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("change_type", sa.String(32), nullable=False),
        sa.Column("summary", sa.String(512), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_draft_versions_client_id", "draft_versions", ["client_id"])
    op.create_index("ix_draft_versions_draft_id_version_number", "draft_versions", ["draft_id", "version_number"])

    op.create_table(
        "activity_events",
        sa.Column("id", postgresql.UUID(as_uuid=False), primary_key=True),
        sa.Column("client_id", postgresql.UUID(as_uuid=False), sa.ForeignKey("clients.id", ondelete="CASCADE"), nullable=False),
        sa.Column("draft_id", postgresql.UUID(as_uuid=False), sa.ForeignKey("drafts.id", ondelete="CASCADE"), nullable=True),
        sa.Column("event_type", sa.String(64), nullable=False),
        sa.Column("metadata", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_activity_events_client_id", "activity_events", ["client_id"])
    op.create_index("ix_activity_events_draft_id", "activity_events", ["draft_id"])

    op.add_column("reviews", sa.Column("draft_id", postgresql.UUID(as_uuid=False), nullable=True))
    op.add_column("reviews", sa.Column("version_id", postgresql.UUID(as_uuid=False), nullable=True))
    op.create_foreign_key("fk_reviews_draft_id", "reviews", "drafts", ["draft_id"], ["id"], ondelete="SET NULL")
    op.create_foreign_key("fk_reviews_version_id", "reviews", "draft_versions", ["version_id"], ["id"], ondelete="SET NULL")
    op.create_index("ix_reviews_draft_id", "reviews", ["draft_id"])

    op.add_column("rewrites", sa.Column("draft_id", postgresql.UUID(as_uuid=False), nullable=True))
    op.create_foreign_key("fk_rewrites_draft_id", "rewrites", "drafts", ["draft_id"], ["id"], ondelete="SET NULL")
    op.create_index("ix_rewrites_draft_id", "rewrites", ["draft_id"])


def downgrade() -> None:
    op.drop_index("ix_rewrites_draft_id", table_name="rewrites")
    op.drop_constraint("fk_rewrites_draft_id", "rewrites", type_="foreignkey")
    op.drop_column("rewrites", "draft_id")

    op.drop_index("ix_reviews_draft_id", table_name="reviews")
    op.drop_constraint("fk_reviews_version_id", "reviews", type_="foreignkey")
    op.drop_constraint("fk_reviews_draft_id", "reviews", type_="foreignkey")
    op.drop_column("reviews", "version_id")
    op.drop_column("reviews", "draft_id")

    op.drop_table("activity_events")
    op.drop_table("draft_versions")
    op.drop_table("drafts")
