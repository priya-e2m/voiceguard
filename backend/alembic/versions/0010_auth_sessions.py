from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision="0010_auth_sessions"
down_revision="0009_user_setup"
branch_labels=None
depends_on=None

def upgrade():
    op.create_table("auth_sessions",
        sa.Column("id",postgresql.UUID(as_uuid=False),primary_key=True),
        sa.Column("user_id",postgresql.UUID(as_uuid=False),sa.ForeignKey("users.id",ondelete="CASCADE"),nullable=False),
        sa.Column("created_at",sa.DateTime(timezone=True),server_default=sa.func.now(),nullable=False))
    op.create_index("ix_auth_sessions_user_id","auth_sessions",["user_id"])

def downgrade():
    op.drop_table("auth_sessions")
