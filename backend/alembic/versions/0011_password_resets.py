from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql
revision="0011_password_resets"
down_revision="0010_auth_sessions"
branch_labels=None
depends_on=None
def upgrade():
    op.create_table("password_resets",
        sa.Column("token_hash",sa.String(64),primary_key=True),
        sa.Column("user_id",postgresql.UUID(as_uuid=False),sa.ForeignKey("users.id",ondelete="CASCADE"),nullable=False),
        sa.Column("expires_at",sa.DateTime(timezone=True),nullable=False))
    op.create_index("ix_password_resets_user_id","password_resets",["user_id"])
def downgrade():
    op.drop_table("password_resets")
