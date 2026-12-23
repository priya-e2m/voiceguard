"""Track embedding provenance per guide."""
from alembic import op
import sqlalchemy as sa
revision = "0005_embedding_provenance"
down_revision = "0004_add_ingestion_tracking"
branch_labels = None
depends_on = None

def upgrade():
    op.add_column("brand_guides", sa.Column("embedding_model", sa.String(128), nullable=True))
    op.add_column("brand_guides", sa.Column("embedding_dim", sa.Integer(), nullable=True))

def downgrade():
    op.drop_column("brand_guides", "embedding_dim")
    op.drop_column("brand_guides", "embedding_model")
