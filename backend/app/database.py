from collections.abc import Generator
from contextvars import ContextVar
import os
from time import perf_counter
from sqlalchemy import create_engine, event
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import get_settings


class Base(DeclarativeBase):
    pass


settings = get_settings()
engine = create_engine(
    settings.database_url,
    pool_pre_ping=True,
    pool_size=int(os.getenv("DB_POOL_SIZE", "5")),
    max_overflow=int(os.getenv("DB_MAX_OVERFLOW", "5")),
    pool_recycle=int(os.getenv("DB_POOL_RECYCLE_SECONDS", "300")),
    hide_parameters=True,
    connect_args={"connect_timeout": 5, "options": "-c statement_timeout=15000"},
)
request_db_metrics: ContextVar[dict | None] = ContextVar("request_db_metrics", default=None)


@event.listens_for(engine, "before_cursor_execute")
def _start_query_timer(conn, cursor, statement, parameters, context, executemany):
    metrics = request_db_metrics.get()
    if metrics is not None:
        context._voiceguard_query_started = perf_counter()


@event.listens_for(engine, "after_cursor_execute")
def _finish_query_timer(conn, cursor, statement, parameters, context, executemany):
    metrics = request_db_metrics.get()
    started = getattr(context, "_voiceguard_query_started", None)
    if metrics is not None and started is not None:
        metrics["queries"] += 1
        metrics["db_ms"] += (perf_counter() - started) * 1000
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
