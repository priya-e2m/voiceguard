from datetime import datetime, timezone
import json
from typing import Sequence
from unittest.mock import MagicMock

from fastapi.testclient import TestClient

from app.database import get_db
from app.main import app
from app.models import Client, GuideChunk, Review, Rule
from app.services.ai_reviewer import AIReviewerProvider
from app.services.embeddings import EmbeddingProvider
from app.services.retrieval import retrieve_client_chunks


class FakeEmbedder(EmbeddingProvider):
    def embed_texts(self, texts: Sequence[str]) -> list[list[float]]:
        return [[0.1] * 768 for _ in texts]


class FakeAIReviewer(AIReviewerProvider):
    def generate_review_json(self, draft: str, guidelines: Sequence[str]) -> str:
        return json.dumps(
            {
                "suggestions": [
                    {
                        "sentence": "Buy now before it is gone!",
                        "rule_quote": "Avoid aggressive sales language.",
                        "issue_type": "aggressive_sales",
                        "explanation": "Too pushy for GlowNest.",
                        "suggested_fix": "Explore our gentle routine when you are ready.",
                    }
                ]
            }
        )


def test_client_isolation_sql_where_clause(monkeypatch) -> None:
    """Verify retrieve_client_chunks always filters by client_id in SQL WHERE."""
    mock_db = MagicMock()
    mock_db.info = {"owner_id":"test-owner"}
    monkeypatch.setattr("app.auth.jwt.get_owned_client", lambda *args: None)
    mock_row = MagicMock(id="chunk-glow-1", content="GlowNest tone is caring.")
    mock_db.execute.return_value.fetchall.return_value = [mock_row]

    results = retrieve_client_chunks(mock_db, client_id="glownest-id", query_embedding=[0.1] * 768, limit=5)

    assert len(results) == 1
    assert results[0].content == "GlowNest tone is caring."
    executed_sql = str(mock_db.execute.call_args[0][0])
    assert "WHERE client_id = :client_id" in executed_sql
    assert mock_db.execute.call_args[0][1]["client_id"] == "glownest-id"


def test_post_reviews_integration_with_mocked_llm(monkeypatch) -> None:
    """Full POST /reviews integration test with mocked DB session, embedder, and LLM."""
    glow_client = Client(
        id="client-glow",
        name="GlowNest",
        industry="Skincare",
        brand_voice="Friendly and caring",
    )
    rule = Rule(
        id="rule-1",
        client_id="client-glow",
        guide_id="guide-1",
        rule_type="banned_word",
        pattern="miracle",
        replacement="effective",
        original_quote="Banned: miracle, guaranteed.",
        severity="warning",
    )
    chunk = GuideChunk(
        id="chunk-1",
        client_id="client-glow",
        guide_id="guide-1",
        section="Tone",
        content="Avoid aggressive sales language.",
        embedding=[0.1] * 768,
    )

    mock_db = MagicMock()
    mock_db.query.return_value.filter.return_value.first.side_effect = [glow_client, None]
    mock_db.query.return_value.filter.return_value.all.return_value = [rule]

    from app.config import get_settings
    from app.models import BrandGuide
    settings = get_settings()
    mock_db.query.return_value.filter.return_value.order_by.return_value.first.return_value = BrandGuide(
        id="guide-1", client_id="client-glow", version=1, raw_text="Avoid aggressive sales language.",
        embedding_model=settings.embedding_model, embedding_dim=settings.embedding_dimension)

    def fake_refresh(obj):
        if isinstance(obj, Review):
            obj.id = "review-123"
            obj.created_at = datetime.now(timezone.utc)
            obj.suggestions = []

    mock_db.refresh.side_effect = fake_refresh

    monkeypatch.setattr("app.services.review_service.get_embedding_provider", lambda: FakeEmbedder())
    monkeypatch.setattr("app.services.ai_reviewer.get_ai_reviewer_provider", lambda: FakeAIReviewer())
    monkeypatch.setattr("app.services.review_service.retrieve_client_chunks", lambda db, client_id, query_embedding, limit=5: [chunk])

    app.dependency_overrides[get_db] = lambda: mock_db
    try:
        client = TestClient(app)
        resp = client.post(
            "/reviews",
            json={
                "client_id": "client-glow",
                "draft": "This miracle serum works. Buy now before it is gone!",
            },
        )
        assert resp.status_code == 201
        data = resp.json()
        assert data["client_id"] == "client-glow"
        assert data["status"] == "pending"
    finally:
        app.dependency_overrides.clear()

