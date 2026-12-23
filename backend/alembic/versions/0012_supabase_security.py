"""Bind ownership to Supabase identities and protect public tables."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0012_supabase_security"
down_revision = "0011_password_resets"
branch_labels = depends_on = None

DIRECT = ("brand_guides","guide_chunks","rules","drafts","draft_versions",
          "reviews","activity_events","ingestion_jobs")
INDIRECT = {
    "suggestions": "exists (select 1 from public.reviews r join public.clients c on c.id=r.client_id where r.id=suggestions.review_id and c.owner_id=auth.uid())",
    "rewrites": "exists (select 1 from public.reviews r join public.clients c on c.id=r.client_id where r.id=rewrites.review_id and c.owner_id=auth.uid())",
    "ingestion_steps": "exists (select 1 from public.ingestion_jobs j join public.clients c on c.id=j.client_id where j.id=ingestion_steps.job_id and c.owner_id=auth.uid())",
}

def upgrade():
    conn = op.get_bind()
    # Legacy VoiceGuard IDs cannot safely be inferred from an email or silently reassigned.
    for table in ("clients", "workspace_setup"):
        bad = conn.execute(sa.text(f"select count(*) from {table} t left join auth.users u on u.id=t.owner_id where u.id is null")).scalar_one()
        if bad:
            raise RuntimeError(f"{table} has unmapped legacy owners. Back up and explicitly map them to auth.users IDs before upgrading.")
        for fk in sa.inspect(conn).get_foreign_keys(table):
            if fk["constrained_columns"] == ["owner_id"]:
                op.drop_constraint(fk["name"], table, type_="foreignkey")
        op.create_foreign_key(f"fk_{table}_auth_owner", table, "users", ["owner_id"], ["id"],
                              referent_schema="auth", ondelete="CASCADE")
    op.alter_column("clients","owner_id",nullable=False)
    op.create_table("rate_limits",
        sa.Column("key",sa.Text(),primary_key=True),
        sa.Column("window_start",sa.DateTime(timezone=True),primary_key=True),
        sa.Column("count",sa.Integer(),nullable=False))
    op.create_index("ix_rate_limits_window_start","rate_limits",["window_start"])
    op.execute("alter table public.clients enable row level security")
    op.execute("create policy tenant_owner on public.clients for all to authenticated using (owner_id=auth.uid()) with check (owner_id=auth.uid())")
    for table in DIRECT:
        op.execute(f"create index if not exists ix_{table}_client_id_rls on public.{table}(client_id)")
        op.execute(f"alter table public.{table} enable row level security")
        predicate=f"exists (select 1 from public.clients c where c.id={table}.client_id and c.owner_id=auth.uid())"
        op.execute(f"create policy tenant_owner on public.{table} for all to authenticated using ({predicate}) with check ({predicate})")
    for table, predicate in INDIRECT.items():
        op.execute(f"alter table public.{table} enable row level security")
        op.execute(f"create policy tenant_owner on public.{table} for all to authenticated using ({predicate}) with check ({predicate})")
    op.execute("alter table public.workspace_setup enable row level security")
    op.execute("create policy tenant_owner on public.workspace_setup for all to authenticated using (owner_id=auth.uid()) with check (owner_id=auth.uid())")
    # Internal tables are accessible to the trusted backend role only.
    for table in ("rate_limits","users","auth_sessions","password_resets","legacy_workspace_setup","alembic_version"):
        op.execute(f"alter table public.{table} enable row level security")

def downgrade():
    raise RuntimeError("Identity migration requires an explicit backup and reverse mapping; automatic downgrade is unsafe.")
