"""Persist client-scoped brand assistant chats."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0014_brand_assistant"
down_revision = "0013_query_performance"
branch_labels = depends_on = None


def upgrade():
    op.create_table(
        "chat_sessions",
        sa.Column("id", postgresql.UUID(as_uuid=False), primary_key=True),
        sa.Column("client_id", postgresql.UUID(as_uuid=False), sa.ForeignKey("clients.id", ondelete="CASCADE"), nullable=False),
        sa.Column("owner_id", postgresql.UUID(as_uuid=False), sa.ForeignKey("auth.users.id", ondelete="CASCADE", onupdate="CASCADE", name="fk_chat_sessions_auth_owner"), nullable=False),
        sa.Column("title", sa.String(255), nullable=False, server_default="New chat"),
        sa.Column("progress", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
    )
    op.execute("CREATE INDEX ix_chat_sessions_client_updated ON public.chat_sessions (client_id, updated_at DESC)")
    op.create_index("ix_chat_sessions_owner", "chat_sessions", ["owner_id"])
    op.create_table(
        "chat_messages",
        sa.Column("id", postgresql.UUID(as_uuid=False), primary_key=True),
        sa.Column("session_id", postgresql.UUID(as_uuid=False), sa.ForeignKey("chat_sessions.id", ondelete="CASCADE"), nullable=False),
        sa.Column("client_id", postgresql.UUID(as_uuid=False), sa.ForeignKey("clients.id", ondelete="CASCADE"), nullable=False),
        sa.Column("owner_id", postgresql.UUID(as_uuid=False), sa.ForeignKey("auth.users.id", ondelete="CASCADE", onupdate="CASCADE", name="fk_chat_messages_auth_owner"), nullable=False),
        sa.Column("role", sa.String(16), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("verification", postgresql.JSONB(), nullable=True),
        sa.Column("rules_applied", postgresql.JSONB(), nullable=False, server_default=sa.text("'[]'::jsonb")),
        sa.Column("model", sa.String(128), nullable=True),
        sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("token_counts", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("feedback", sa.String(16), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
        sa.CheckConstraint("role IN ('user','assistant')", name="ck_chat_messages_role"),
        sa.CheckConstraint("feedback IS NULL OR feedback IN ('up','down')", name="ck_chat_messages_feedback"),
    )
    op.create_index("ix_chat_messages_session_created", "chat_messages", ["session_id", "created_at"])
    op.create_index("ix_chat_messages_client_created", "chat_messages", ["client_id", "created_at"])
    for table in ("chat_sessions", "chat_messages"):
        op.execute(f"ALTER TABLE public.{table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE public.{table} FORCE ROW LEVEL SECURITY")
        predicate = f"owner_id = (select auth.uid()) AND EXISTS (SELECT 1 FROM public.clients c WHERE c.id = {table}.client_id AND c.owner_id = (select auth.uid()))"
        if table == "chat_messages":
            predicate += " AND EXISTS (SELECT 1 FROM public.chat_sessions s WHERE s.id = chat_messages.session_id AND s.client_id = chat_messages.client_id AND s.owner_id = chat_messages.owner_id)"
        op.execute(f"CREATE POLICY tenant_owner ON public.{table} FOR ALL TO authenticated USING ({predicate}) WITH CHECK ({predicate})")


def downgrade():
    op.drop_table("chat_messages")
    op.drop_table("chat_sessions")
