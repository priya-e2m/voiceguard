"""Read-only PostgreSQL connection check. Run with python -m scripts.check_database."""
import os
from pathlib import Path
import sys

from dotenv import load_dotenv
from sqlalchemy import create_engine, text
from sqlalchemy.pool import NullPool

from app.database_url import normalize_database_url


def main() -> int:
    # Railway variables take precedence over the local, git-ignored .env.
    load_dotenv(Path(__file__).resolve().parents[2] / ".env", override=False)
    load_dotenv(Path.cwd() / ".env", override=False)
    raw_url = os.getenv("DATABASE_URL", "").strip()
    if not raw_url:
        print("DATABASE_URL is missing. Set it in .env or Railway Variables.", file=sys.stderr)
        return 1
    engine = None
    try:
        url = normalize_database_url(raw_url)
        engine = create_engine(url, poolclass=NullPool, connect_args={"connect_timeout": 10})
        with engine.connect() as connection:
            connection.exec_driver_sql("SET TRANSACTION READ ONLY")
            connection.execute(text("SELECT 1")).scalar_one()
            vector = connection.execute(text(
                "SELECT EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'vector')"
            )).scalar_one()
        print("PostgreSQL connection successful.")
        print("pgvector available:", "yes" if vector else "no")
        return 0
    except Exception as exc:
        # Driver errors can include connection details. Never print the URL or raw exception.
        detail = str(getattr(exc, "orig", exc)).lower()
        if "translate host" in detail or "name or service" in detail:
            hint = "DNS lookup failed. For IPv4-only networks, use the Supabase Session pooler URL."
        elif "password authentication failed" in detail:
            hint = "Authentication failed. Check the database password and URL encoding."
        elif "network is unreachable" in detail or "timeout" in detail or "timed out" in detail:
            hint = "Network connection failed. Check connectivity or use the Session pooler URL."
        else:
            hint = "Check DATABASE_URL, PostgreSQL access and SSL settings."
        print("Database connection failed. " + hint, file=sys.stderr)
        return 1
    finally:
        if engine is not None:
            engine.dispose()


if __name__ == "__main__":
    sys.exit(main())
