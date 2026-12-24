"""PostgreSQL sliding-window limits. Authentication is independent of store failures."""
import logging
import os
import threading
import time
from dataclasses import dataclass
from typing import Protocol

from fastapi import Depends, Request, Response
from fastapi.responses import JSONResponse
from fastapi import HTTPException
from sqlalchemy import text

from app.auth.jwt import CurrentUser, get_current_user
from app.database import engine, get_db
from sqlalchemy.orm import Session
from app.auth.jwt import get_owned_client

log = logging.getLogger(__name__)


class RateLimitStore(Protocol):
    def consume(self, key: str, limit: int, seconds: int) -> tuple[bool, int, int]: ...
    def cleanup(self) -> None: ...


class PostgresRateLimitStore:
    def consume(self, key, limit, seconds):
        # Serialize a key across replicas. One-second buckets approximate a sliding window.
        with engine.begin() as conn:
            conn.execute(text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"), {"key": key})
            row = conn.execute(text("""
                SELECT coalesce(sum(count),0), min(window_start)
                FROM rate_limits WHERE key=:key AND window_start > date_trunc('second', now()) - (:seconds * interval '1 second')
            """), {"key": key, "seconds": seconds}).one()
            count, oldest = row
            if count >= limit:
                now = conn.execute(text("SELECT extract(epoch from now())")).scalar_one()
                retry = max(1, int(oldest.timestamp() + seconds - float(now)) + 1)
                return False, 0, retry
            conn.execute(text("""
                INSERT INTO rate_limits(key,window_start,count) VALUES (:key,date_trunc('second',now()),1)
                ON CONFLICT(key,window_start) DO UPDATE SET count=rate_limits.count+1
            """), {"key": key})
            return True, limit-int(count)-1, seconds

    def cleanup(self):
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM rate_limits WHERE window_start < now() - interval '2 days'"))


store: RateLimitStore = PostgresRateLimitStore()


def client_ip(request: Request) -> str:
    # Uvicorn may already normalize request.client using its trusted-proxy settings.
    # Never trust arbitrary X-Forwarded-For headers.
    return request.client.host if request.client else "unknown"


def limits(request: Request):
    path = request.url.path
    if request.method == "POST" and path.startswith("/clients/") and "/chat/sessions/" in path and path.endswith("/messages"):
        return [(os.getenv("ASSISTANT_RATE_PER_MINUTE", "10"), 60),
                (os.getenv("ASSISTANT_RATE_PER_DAY", "100"), 86400)], "assistant"
    if request.method == "POST":
        if path.endswith("/rewrite"):
            return [(os.getenv("RATE_REWRITE_MINUTE","5"),60),(os.getenv("RATE_REWRITE_DAY","50"),86400)], "rewrite"
        if path == "/reviews" or path.endswith("/review"):
            return [(os.getenv("RATE_REVIEW_MINUTE","10"),60),(os.getenv("RATE_REVIEW_DAY","100"),86400)], "review"
        if path.endswith("/guides"):
            return [(os.getenv("RATE_UPLOAD_HOUR","5"),3600)], "upload"
        if path.endswith("/retrieval-test"):
            return [(os.getenv("RATE_RETRIEVAL_MINUTE","20"),60)], "retrieval"
    return [(os.getenv("RATE_USER_MINUTE","120"),60)], "general"


async def enforce(request: Request, response: Response, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    cid = request.path_params.get("client_id") or request.path_params.get("cid")
    if cid:
        get_owned_client(cid, user, db)
    # Read-only list and detail requests should not acquire a second database
    # connection and write a limiter row before running their actual query.
    # Keep the shared atomic limiter for operations that spend Gemini quota or
    # start ingestion, plus other state-changing requests.
    if request.method == "GET":
        return
    windows, category = limits(request)
    if category == "assistant":
        try:
            body = await request.json()
            content = body.get("content") if isinstance(body, dict) else None
            session_id = request.path_params.get("session_id")
            if cid and session_id and isinstance(content, str):
                from app.services.brand_assistant import get_cached_for_session
                _, cached = get_cached_for_session(db, cid, session_id, content)
                if cached is not None:
                    return
        except (ValueError, TypeError):
            pass
    if category == "review":
        # A cached review does not consume the LLM review allowance.
        from app.models import BrandGuide, Draft
        from app.services.cache import get_cached_review
        try:
            if request.path_params.get("draft_id") and cid:
                row = db.query(Draft).filter(Draft.id == request.path_params["draft_id"], Draft.client_id == cid).first()
                draft = row.current_text if row else None
            else:
                body = await request.json()
                if not isinstance(body, dict):
                    return
                cid = body.get("client_id")
                draft = body.get("draft")
                if cid:
                    get_owned_client(cid, user, db)
            guide = db.query(BrandGuide).filter(BrandGuide.client_id == cid, BrandGuide.is_active.is_(True)).order_by(BrandGuide.created_at.desc()).first() if cid else None
            from app.config import get_settings
            settings = get_settings()
            if (guide and guide.embedding_model == settings.embedding_model
                    and guide.embedding_dim == settings.embedding_dimension
                    and isinstance(draft, str) and get_cached_review(cid, guide.version, draft) is not None):
                windows, category = [(os.getenv("RATE_USER_MINUTE","120"),60)], "general"
        except (ValueError, TypeError):
            pass
    result = consume("user:" + user.id + ":" + category, windows)
    if result:
        limit, remaining, reset = result
        response.headers["X-RateLimit-Limit"] = str(limit)
        response.headers["X-RateLimit-Remaining"] = str(remaining)
        response.headers["X-RateLimit-Reset"] = str(int(time.time()) + reset)


def consume(key, windows):
    result = None
    for raw_limit, seconds in windows:
        limit = int(raw_limit)
        if limit < 1:
            raise ValueError("Rate limits must be positive")
        try:
            allowed, remaining, reset = store.consume(key + ":" + str(seconds), limit, seconds)
        except Exception:
            log.warning("Rate limit store unavailable; allowing authenticated request")
            continue
        if not allowed:
            headers = {"Retry-After": str(reset), "X-RateLimit-Limit": str(limit),
                       "X-RateLimit-Remaining": "0", "X-RateLimit-Reset": str(int(time.time()) + reset)}
            raise HTTPException(429, detail={"error":"rate_limited","message":"Too many requests",
                "retry_after_seconds":reset}, headers=headers)
        result = (limit, remaining, reset)
    return result


_guard_lock = threading.Lock()
_calls = []


def gemini_guard():
    """Process-local quota guard shared by generation and embedding calls."""
    cap = int(os.getenv("GEMINI_CALLS_PER_MINUTE", "10"))
    now = time.monotonic()
    with _guard_lock:
        _calls[:] = [t for t in _calls if now-t < 60]
        if len(_calls) >= cap:
            retry = max(1, int(60-(now-_calls[0]))+1) if _calls else 60
            raise HTTPException(429, detail={"error":"rate_limited","message":"Gemini quota temporarily reached",
                "retry_after_seconds":retry}, headers={"Retry-After":str(retry),
                "X-RateLimit-Limit":str(cap),"X-RateLimit-Remaining":"0",
                "X-RateLimit-Reset":str(int(time.time())+retry)})
        _calls.append(now)


async def cleanup_loop():
    import asyncio
    while True:
        try:
            await asyncio.to_thread(store.cleanup)
        except Exception:
            log.warning("Rate limit cleanup unavailable")
        await asyncio.sleep(3600)
