"""Add ingestion tracking tables and columns

Revision ID: 0004_add_ingestion_tracking
Revises: 0003_add_client_workspaces
Create Date: 2026-12-22
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0004_add_ingestion_tracking"
down_revision: Union[str, None] = "0003_add_client_workspaces"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "brand_guides",
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
    )
    op.add_column(
        "guide_chunks",
        sa.Column("embedding_status", sa.String(32), nullable=False, server_default="pending"),
    )
    op.add_column(
        "guide_chunks",
        sa.Column("token_count", sa.Integer(), nullable=False, server_default="0"),
    )

    op.create_table(
        "ingestion_jobs",
        sa.Column("id", postgresql.UUID(as_uuid=False), primary_key=True),
        sa.Column("client_id", postgresql.UUID(as_uuid=False), sa.ForeignKey("clients.id", ondelete="CASCADE"), nullable=False),
        sa.Column("guide_id", postgresql.UUID(as_uuid=False), sa.ForeignKey("brand_guides.id", ondelete="CASCADE"), nullable=False),
        sa.Column("status", sa.String(32), nullable=False, server_default="processing"),
        sa.Column("overall_progress", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("error", sa.Text(), nullable=True),
    )
    op.create_index("ix_ingestion_jobs_client_id", "ingestion_jobs", ["client_id"])
    op.create_index("ix_ingestion_jobs_guide_id", "ingestion_jobs", ["guide_id"])

    op.create_table(
        "ingestion_steps",
        sa.Column("id", postgresql.UUID(as_uuid=False), primary_key=True),
        sa.Column("job_id", postgresql.UUID(as_uuid=False), sa.ForeignKey("ingestion_jobs.id", ondelete="CASCADE"), nullable=False),
        sa.Column("step_key", sa.String(64), nullable=False),
        sa.Column("status", sa.String(32), nullable=False, server_default="waiting"),
        sa.Column("metrics", sa.JSON(), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("error", sa.Text(), nullable=True),
    )
    op.create_index("ix_ingestion_steps_job_id", "ingestion_steps", ["job_id"])


def downgrade() -> None:
    op.drop_index("ix_ingestion_steps_job_id", table_name="ingestion_steps")
    op.drop_table("ingestion_steps")

    op.drop_index("ix_ingestion_jobs_guide_id", table_name="ingestion_jobs")
    op.drop_index("ix_ingestion_jobs_client_id", table_name="ingestion_jobs")
    op.drop_table("ingestion_jobs")

    op.drop_column("guide_chunks", "token_count")
    op.drop_column("guide_chunks", "embedding_status")
    op.drop_column("brand_guides", "is_active")
