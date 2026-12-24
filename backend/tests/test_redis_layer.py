from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.main import app
from app.services import cache
from app.services.review_service import create_review


class InMemoryRedis:
    """Minimal in-memory Redis mock for unit testing cache keys & isolation."""

    def __init__(self) -> None:
        self.store: dict[str, str] = {}
        self.zsets: dict[str, dict[str, float]] = {}

    def ping(self) -> bool:
        return True

    def get(self, key: str):
        return self.store.get(key)

    def setex(self, key: str, ttl: int, value: str) -> bool:
        self.store[key] = value
        return True

    def delete(self, *keys: str) -> int:
        count = 0
        for k in keys:
            if k in self.store:
                del self.store[k]
                count += 1
        return count

    def scan_iter(self, match: str = "*"):
        prefix = match.rstrip("*")
        return [k for k in list(self.store.keys()) if k.startswith(prefix)]


def test_cache_key_isolation_across_clients() -> None:
    fake_redis = InMemoryRedis()
    with patch("app.services.cache.get_redis_client", return_value=fake_redis):
        cache.set_cached_rules("client-a", 1, [{"pattern": "miracle"}])
        cache.set_cached_rules("client-b", 1, [{"pattern": "guarantee"}])

        assert cache.get_cached_rules("client-a", 1) == [{"pattern": "miracle"}]
        assert cache.get_cached_rules("client-b", 1) == [{"pattern": "guarantee"}]

        cache.set_cached_review("client-a", 1, "same draft", {"suggestions": [{"source": "code"}], "warnings": []})
        assert cache.get_cached_review("client-a", 1, "same draft") is not None
        assert cache.get_cached_review("client-b", 1, "same draft") is None


def test_review_cache_hit_skips_llm() -> None:
    cached_payload = {
        "suggestions": [
            {
                "rule_id": None,
                "source": "ai",
                "issue_type": "tone",
                "start_offset": 0,
                "end_offset": 5,
                "original_text": "Hello",
                "rule_quote": "Be formal",
                "explanation": "Too casual",
                "suggested_fix": "Greetings",
            }
        ],
        "warnings": [],
    }

    db = MagicMock()
    from app.config import get_settings
    settings = get_settings()
    guide = SimpleNamespace(version=2, raw_text="Be formal", embedding_model=settings.embedding_model, embedding_dim=settings.embedding_dimension)
    db.query.return_value.filter.return_value.order_by.return_value.first.return_value = guide

    with (
        patch("app.services.review_service.get_cached_review", return_value=cached_payload),
        patch("app.services.review_service.run_ai_review") as mock_ai,
    ):
        review, warnings, is_cached = create_review(db=db, client_id="client-1", draft="Hello world")

    assert is_cached is True
    assert warnings == []
    assert review.original_draft == "Hello world"
    mock_ai.assert_not_called()


def test_app_works_when_redis_unavailable() -> None:
    with patch("app.services.cache.redis.Redis.from_url", side_effect=ConnectionError("Redis down")):
        with patch("app.services.cache.get_settings", return_value=SimpleNamespace(redis_url="redis://redis.example.invalid:6379/0")):
            assert cache.get_redis_client() is None
            assert cache.get_cached_rules("c1", 1) is None
            assert cache.set_cached_rules("c1", 1, []) is False
            assert cache.get_cached_review("c1", 1, "draft") is None
            assert cache.set_cached_review("c1", 1, "draft", {}) is False
            allowed, retry_after = cache.check_rate_limit("198.51.100.12")
            assert allowed is True
            assert retry_after == 0


def test_rate_limit_returns_429_with_retry_after() -> None:
    from app.rate_limit import consume
    from fastapi import HTTPException
    import pytest
    with patch("app.rate_limit.store.consume", return_value=(False, 0, 42)):
        with pytest.raises(HTTPException) as error:
            consume("user:test:review", [(10, 60)])
    assert error.value.status_code == 429
    assert error.value.headers["Retry-After"] == "42"

