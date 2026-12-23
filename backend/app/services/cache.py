import hashlib
import json
import logging
import time
import uuid
from typing import Any, Optional

from fastapi import HTTPException, Request, status
import redis

from app.config import get_settings

logger = logging.getLogger(__name__)

RULES_CACHE_TTL = 3600
REVIEW_CACHE_TTL = 86400
RATE_LIMIT_MAX_REQUESTS = 20
RATE_LIMIT_WINDOW_SECONDS = 60


def get_redis_client() -> Optional[redis.Redis]:
    """Return a Redis client if configured and reachable, otherwise None."""
    settings = get_settings()
    if not settings.redis_url:
        return None
    try:
        client = redis.Redis.from_url(
            settings.redis_url,
            decode_responses=True,
            socket_connect_timeout=1.5,
            socket_timeout=1.5,
        )
        client.ping()
        return client
    except Exception as exc:
        logger.warning("Redis unavailable, falling back without cache: %s", exc)
        return None


def _rules_key(client_id: str, guide_version: int) -> str:
    return f"rules:{client_id}:{guide_version}"


def _review_key(client_id: str, guide_version: int, draft: str) -> str:
    draft_hash = hashlib.sha256(draft.encode("utf-8")).hexdigest()
    return f"review:{client_id}:{guide_version}:{draft_hash}"


def get_cached_rules(client_id: str, guide_version: int) -> Optional[list[dict[str, Any]]]:
    client = get_redis_client()
    if not client:
        return None
    try:
        raw = client.get(_rules_key(client_id, guide_version))
        if raw is None:
            return None
        return json.loads(raw)
    except Exception as exc:
        logger.warning("Failed to read rules cache: %s", exc)
        return None


def set_cached_rules(
    client_id: str,
    guide_version: int,
    rules: list[dict[str, Any]],
    ttl: int = RULES_CACHE_TTL,
) -> bool:
    client = get_redis_client()
    if not client:
        return False
    try:
        client.setex(_rules_key(client_id, guide_version), ttl, json.dumps(rules))
        return True
    except Exception as exc:
        logger.warning("Failed to write rules cache: %s", exc)
        return False


def invalidate_rules_cache(client_id: str, guide_version: Optional[int] = None) -> bool:
    client = get_redis_client()
    if not client:
        return False
    try:
        if guide_version is not None:
            client.delete(_rules_key(client_id, guide_version))
        else:
            keys = list(client.scan_iter(match=f"rules:{client_id}:*"))
            keys.extend(client.scan_iter(match=f"review:{client_id}:*"))
            if keys:
                client.delete(*keys)
        return True
    except Exception as exc:
        logger.warning("Failed to invalidate rules cache: %s", exc)
        return False


def get_cached_review(client_id: str, guide_version: int, draft: str) -> Optional[dict[str, Any]]:
    client = get_redis_client()
    if not client:
        return None
    try:
        raw = client.get(_review_key(client_id, guide_version, draft))
        if raw is None:
            return None
        return json.loads(raw)
    except Exception as exc:
        logger.warning("Failed to read review cache: %s", exc)
        return None


def set_cached_review(
    client_id: str,
    guide_version: int,
    draft: str,
    payload: dict[str, Any],
    ttl: int = REVIEW_CACHE_TTL,
) -> bool:
    client = get_redis_client()
    if not client:
        return False
    try:
        client.setex(_review_key(client_id, guide_version, draft), ttl, json.dumps(payload))
        return True
    except Exception as exc:
        logger.warning("Failed to write review cache: %s", exc)
        return False


def check_rate_limit(
    ip: str,
    limit: int = RATE_LIMIT_MAX_REQUESTS,
    window_seconds: int = RATE_LIMIT_WINDOW_SECONDS,
) -> tuple[bool, int]:
    """Sliding-window rate limiter using Redis sorted sets.

    Returns (allowed, retry_after_seconds). Falls back to (True, 0) if Redis is down.
    """
    client = get_redis_client()
    if not client:
        return True, 0

    key = f"ratelimit:{ip}"
    now = time.time()
    window_start = now - window_seconds

    try:
        pipe = client.pipeline()
        pipe.zremrangebyscore(key, 0, window_start)
        pipe.zcard(key)
        _, current_count = pipe.execute()

        if current_count >= limit:
            oldest = client.zrange(key, 0, 0, withscores=True)
            retry_after = window_seconds
            if oldest:
                oldest_ts = oldest[0][1]
                retry_after = max(1, int(window_seconds - (now - oldest_ts)) + 1)
            return False, retry_after

        member = f"{now}:{uuid.uuid4().hex}"
        pipe = client.pipeline()
        pipe.zadd(key, {member: now})
        pipe.expire(key, window_seconds)
        pipe.execute()
        return True, 0
    except Exception as exc:
        logger.warning("Rate limiter Redis error, allowing request: %s", exc)
        return True, 0


def rate_limit_dependency(request: Request) -> None:
    """FastAPI dependency enforcing 20 requests per 60s per client IP."""
    client_ip = request.client.host if request.client else "unknown"
    allowed, retry_after = check_rate_limit(client_ip)
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Rate limit exceeded. Try again later.",
            headers={"Retry-After": str(retry_after)},
        )
