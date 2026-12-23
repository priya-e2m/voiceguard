from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql
revision="0008_users"
down_revision="0007_review_warnings"
branch_labels=None
depends_on=None
def upgrade():
    op.create_table("users",sa.Column("id",postgresql.UUID(as_uuid=False),primary_key=True),
      sa.Column("name",sa.String(255),nullable=False),sa.Column("email",sa.String(255),unique=True,nullable=False),
      sa.Column("password_hash",sa.Text,nullable=False),sa.Column("token_version",sa.Integer,nullable=False,server_default="0"),
      sa.Column("created_at",sa.DateTime(timezone=True),server_default=sa.func.now()))
    op.add_column("clients",sa.Column("owner_id",postgresql.UUID(as_uuid=False),sa.ForeignKey("users.id",ondelete="CASCADE"),nullable=True))
    op.create_index("ix_clients_owner_id","clients",["owner_id"])
    op.add_column("clients",sa.Column("archived",sa.Boolean,nullable=False,server_default=sa.false()))
    op.add_column("clients",sa.Column("max_length",sa.Integer))
    op.drop_constraint("clients_name_key","clients",type_="unique")
    op.create_unique_constraint("uq_client_owner_name","clients",["owner_id","name"])
def downgrade():
    op.drop_constraint("uq_client_owner_name","clients",type_="unique")
    op.drop_column("clients","max_length")
    op.drop_column("clients","archived")
    op.drop_column("clients","owner_id")
    op.drop_table("users")
