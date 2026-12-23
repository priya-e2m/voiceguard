from sqlalchemy.engine import make_url
from app.database_url import normalize_database_url


def test_supabase_url_uses_psycopg2_and_ssl():
    url = make_url(normalize_database_url(
        "postgresql://postgres:pass%40word@db.example.supabase.co:5432/postgres"
    ))
    assert url.drivername == "postgresql+psycopg2"
    assert url.password == "pass@word"
    assert url.query["sslmode"] == "require"


def test_railway_postgres_scheme_and_existing_ssl_option():
    url = make_url(normalize_database_url(
        "postgres://postgres:password@pooler.supabase.com:5432/postgres?sslmode=verify-full"
    ))
    assert url.drivername == "postgresql+psycopg2"
    assert url.query["sslmode"] == "verify-full"
