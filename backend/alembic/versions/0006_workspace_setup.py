"""Workspace setup state."""
from alembic import op
import sqlalchemy as sa
revision="0006_workspace_setup"
down_revision="0005_embedding_provenance"
branch_labels=None
depends_on=None
def upgrade():
    op.create_table("workspace_setup",sa.Column("version",sa.Integer,primary_key=True),
        sa.Column("state",sa.JSON,nullable=False))
def downgrade():
    op.drop_table("workspace_setup")
