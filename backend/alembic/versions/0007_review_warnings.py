"""Persist reviewer provenance warnings."""
from alembic import op
import sqlalchemy as sa

revision="0007_review_warnings"
down_revision="0006_workspace_setup"
branch_labels=None
depends_on=None

def upgrade():
    op.add_column("reviews",sa.Column("warnings",sa.JSON(),nullable=False,server_default=sa.text("'[]'::json")))

def downgrade():
    op.drop_column("reviews","warnings")
