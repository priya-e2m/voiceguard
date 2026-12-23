from datetime import datetime, timezone
from unittest.mock import MagicMock, patch

from fastapi.testclient import TestClient

from app.database import get_db
from app.main import app
from app.models import BrandGuide, Client, GuideChunk, IngestionJob, IngestionStep
from app.services.ingestion import INGESTION_STEPS, create_ingestion_job, run_ingestion_pipeline
from app.services.retrieval import RetrievedChunk


def _override_db(mock_db: MagicMock):
    app.dependency_overrides[get_db] = lambda: mock_db
    return TestClient(app)


def test_ingestion_job_initializes_all_seven_steps() -> None:
    mock_db = MagicMock()
    guide = BrandGuide(
        id="guide-1",
        client_id="client-1",
        filename="voice.md",
        raw_text="# Tone\nBe concise and clear.",
        version=1,
        status="pending",
        is_active=False,
    )

    job = create_ingestion_job(mock_db, guide, file_size_bytes=28)
    assert job.status == "processing"
    assert job.overall_progress == 28

    added_steps = [
        call.args[0]
        for call in mock_db.add.call_args_list
        if isinstance(call.args[0], IngestionStep)
    ]
    assert [s.step_key for s in added_steps] == list(INGESTION_STEPS)
    assert added_steps[0].status == "done"
    assert added_steps[1].status == "done"
    assert all(s.status == "waiting" for s in added_steps[2:])


def test_failed_ingestion_preserves_previous_active_guide() -> None:
    now = datetime.now(timezone.utc)
    new_guide = BrandGuide(
        id="guide-2",
        client_id="client-1",
        filename="v2.md",
        raw_text="# Tone\nNew rules.",
        version=2,
        status="pending",
        is_active=False,
    )
    job = IngestionJob(
        id="job-2",
        client_id="client-1",
        guide_id="guide-2",
        status="processing",
        overall_progress=28,
        started_at=now,
    )
    steps = [
        IngestionStep(
            id=f"step-{idx}",
            job_id="job-2",
            step_key=key,
            status="done" if key in ("uploaded", "text_extracted") else "waiting",
            metrics={},
        )
        for idx, key in enumerate(INGESTION_STEPS)
    ]

    mock_db = MagicMock()
    mock_db.query.return_value.filter.return_value.all.return_value = steps

    failing_provider = MagicMock()
    failing_provider.embed_texts.side_effect = RuntimeError("Embedding API unavailable")

    try:
        run_ingestion_pipeline(
            mock_db,
            guide=new_guide,
            job=job,
            embedding_provider=failing_provider,
            extracted_rules=[],
        )
        assert False, "Expected RuntimeError"
    except RuntimeError:
        pass

    assert new_guide.status == "failed"
    assert new_guide.is_active is False
    assert job.status == "failed"
    assert "Embedding API unavailable" in (job.error or "")
    failed_steps = [s for s in steps if s.status == "failed"]
    assert len(failed_steps) == 1
    assert failed_steps[0].step_key == "embedded"


def test_mismatched_client_id_returns_404_for_ingestion_endpoints() -> None:
    mock_db = MagicMock()
    mock_db.query.return_value.filter.return_value.first.return_value = None

    client = _override_db(mock_db)
    try:
        r1 = client.get("/clients/client-b/guides/guide-owned-by-a/ingestion")
        assert r1.status_code == 404

        r2 = client.post("/clients/client-b/guides/guide-owned-by-a/ingestion/retry", json={})
        assert r2.status_code == 404

        r3 = client.get("/clients/client-b/guides/guide-owned-by-a/chunks")
        assert r3.status_code == 404
    finally:
        app.dependency_overrides.clear()


def test_retrieval_test_uses_client_scoped_retrieval() -> None:
    mock_db = MagicMock()
    mock_client = Client(
        id="client-1",
        name="Acme",
        industry="SaaS",
        brand_voice="Clear",
        created_at=datetime.now(timezone.utc),
    )
    mock_chunk = GuideChunk(
        id="chunk-1",
        client_id="client-1",
        guide_id="guide-1",
        section="Tone",
        content="Use active voice.",
        embedding=[0.1, 0.2],
        embedding_status="embedded",
        token_count=3,
        created_at=datetime.now(timezone.utc),
    )
    mock_db.query.return_value.filter.return_value.first.return_value = mock_client
    mock_db.query.return_value.filter.return_value.all.return_value = [mock_chunk]

    mock_provider = MagicMock()
    mock_provider.embed_texts.return_value = [[0.1, 0.2]]

    client = _override_db(mock_db)
    try:
        with (
            patch("app.routers.clients.get_embedding_provider", return_value=mock_provider),
            patch(
                "app.routers.clients.retrieve_client_chunks",
                return_value=[RetrievedChunk(id="chunk-1", content="Use active voice.")],
            ) as mock_retrieve,
        ):
            resp = client.post(
                "/clients/client-1/retrieval-test",
                json={"query": "active voice", "top_k": 3},
            )
            assert resp.status_code == 200
            data = resp.json()
            assert len(data) == 1
            assert data[0]["chunk_id"] == "chunk-1"
            assert data[0]["section"] == "Tone"
            mock_retrieve.assert_called_once()
            assert mock_retrieve.call_args.kwargs["client_id"] == "client-1"
            assert mock_retrieve.call_args.kwargs["limit"] == 3
    finally:
        app.dependency_overrides.clear()
