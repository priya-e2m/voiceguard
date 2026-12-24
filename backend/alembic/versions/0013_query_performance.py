"""Add hot-path indexes and keep limiter storage present on upgraded databases."""
from alembic import op

revision = "0013_query_performance"
down_revision = "0012_supabase_security"
branch_labels = depends_on = None


def upgrade():
    op.execute("""
        CREATE TABLE IF NOT EXISTS public.rate_limits (
            key text NOT NULL,
            window_start timestamptz NOT NULL,
            count integer NOT NULL,
            PRIMARY KEY (key, window_start)
        )
    """)
    op.execute("CREATE INDEX IF NOT EXISTS ix_rate_limits_window_start ON public.rate_limits(window_start)")
    indexes = [
        ("clients", "ix_clients_owner_id_perf", "owner_id"),
        ("drafts", "ix_drafts_client_updated_perf", "client_id, updated_at DESC"),
        ("draft_versions", "ix_versions_draft_number_perf", "draft_id, version_number DESC"),
        ("reviews", "ix_reviews_client_created_perf", "client_id, created_at DESC"),
        ("reviews", "ix_reviews_draft_id_perf", "draft_id"),
        ("suggestions", "ix_suggestions_review_status_perf", "review_id, status"),
        ("activity_events", "ix_activity_client_created_perf", "client_id, created_at DESC"),
        ("guide_chunks", "ix_chunks_client_guide_perf", "client_id, guide_id"),
        ("rules", "ix_rules_client_guide_perf", "client_id, guide_id"),
        ("ingestion_steps", "ix_ingestion_steps_job_perf", "job_id"),
    ]
    for table, name, columns in indexes:
        op.execute(f"CREATE INDEX IF NOT EXISTS {name} ON public.{table} ({columns})")

    # Supabase evaluates auth.uid once per statement instead of once per row.
    for table in ("clients", "workspace_setup"):
        op.execute(f"DROP POLICY IF EXISTS tenant_owner ON public.{table}")
        owner_column = "owner_id"
        op.execute(f"CREATE POLICY tenant_owner ON public.{table} FOR ALL TO authenticated "
                   f"USING ({owner_column} = (select auth.uid())) "
                   f"WITH CHECK ({owner_column} = (select auth.uid()))")
    for table in ("brand_guides", "guide_chunks", "rules", "drafts", "draft_versions", "reviews", "activity_events", "ingestion_jobs"):
        op.execute(f"DROP POLICY IF EXISTS tenant_owner ON public.{table}")
        predicate = f"EXISTS (SELECT 1 FROM public.clients c WHERE c.id = {table}.client_id AND c.owner_id = (select auth.uid()))"
        op.execute(f"CREATE POLICY tenant_owner ON public.{table} FOR ALL TO authenticated USING ({predicate}) WITH CHECK ({predicate})")
    indirect = {
        "suggestions": "EXISTS (SELECT 1 FROM public.reviews r JOIN public.clients c ON c.id = r.client_id WHERE r.id = suggestions.review_id AND c.owner_id = (select auth.uid()))",
        "rewrites": "EXISTS (SELECT 1 FROM public.reviews r JOIN public.clients c ON c.id = r.client_id WHERE r.id = rewrites.review_id AND c.owner_id = (select auth.uid()))",
        "ingestion_steps": "EXISTS (SELECT 1 FROM public.ingestion_jobs j JOIN public.clients c ON c.id = j.client_id WHERE j.id = ingestion_steps.job_id AND c.owner_id = (select auth.uid()))",
    }
    for table, predicate in indirect.items():
        op.execute(f"DROP POLICY IF EXISTS tenant_owner ON public.{table}")
        op.execute(f"CREATE POLICY tenant_owner ON public.{table} FOR ALL TO authenticated USING ({predicate}) WITH CHECK ({predicate})")


def downgrade():
    # Index removal and policy replacement are intentionally omitted: these
    # idempotent performance/security adjustments should not weaken a live DB.
    pass
