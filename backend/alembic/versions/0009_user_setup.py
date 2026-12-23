"""Keep setup progress private to each account."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision="0009_user_setup"
down_revision="0008_users"
branch_labels=None
depends_on=None

def upgrade():
    # Preserve the old unowned state without exposing it to registered users.
    op.rename_table("workspace_setup","legacy_workspace_setup")
    op.create_table("workspace_setup",
        sa.Column("owner_id",postgresql.UUID(as_uuid=False),sa.ForeignKey("users.id",ondelete="CASCADE"),primary_key=True),
        sa.Column("version",sa.Integer(),primary_key=True),
        sa.Column("state",sa.JSON(),nullable=False))

def downgrade():
    op.drop_table("workspace_setup")
    op.rename_table("legacy_workspace_setup","workspace_setup")
