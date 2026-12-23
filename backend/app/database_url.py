"""Normalize PostgreSQL URLs supplied by hosting providers."""
from sqlalchemy.engine import make_url


def normalize_database_url(value: str) -> str:
    url = make_url(value.strip())
    if url.drivername in ("postgres", "postgresql"):
        url = url.set(drivername="postgresql+psycopg2")
    host = (url.host or "").lower()
    if (host.endswith(".supabase.co") or host.endswith(".supabase.com")) and "sslmode" not in url.query:
        url = url.update_query_dict({"sslmode": "require"})
    return url.render_as_string(hide_password=False)
