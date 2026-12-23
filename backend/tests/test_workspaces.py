from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock, patch
from types import SimpleNamespace

from fastapi.testclient import TestClient

from app.database import get_db
from app.main import app
from app.models import ActivityEvent, Client, Draft, DraftVersion

def test_current_score_uses_latest_pending_suggestions():
    from app.routers.workspaces import _current_score
    db=MagicMock()
    db.query.return_value.filter.return_value.order_by.return_value.first.return_value=SimpleNamespace(
        suggestions=[SimpleNamespace(source="code",status="pending"),
                     SimpleNamespace(source="ai",status="pending"),
                     SimpleNamespace(source="code",status="accepted")])
    assert _current_score(db,SimpleNamespace(id="draft",client_id="client"))==85


def _override_db(mock_db: MagicMock):
    app.dependency_overrides[get_db] = lambda: mock_db
    return TestClient(app)


def test_client_isolation_returns_404() -> None:
    """Accessing a draft owned by another client must return 404, not 403."""
    mock_db = MagicMock()
    # _get_draft_or_404 queries Draft with (Draft.id == draft_id, Draft.client_id == client_id) -> None
    mock_db.query.return_value.filter.return_value.first.return_value = None

    client = _override_db(mock_db)
    try:
        resp = client.get("/clients/client-b/drafts/draft-owned-by-a")
        assert resp.status_code == 404
        assert resp.json()["detail"] == "Draft not found."
    finally:
        app.dependency_overrides.clear()


@patch("app.routers.workspaces._current_score",return_value=None)
def test_autosave_60s_collapsing(_score) -> None:
    """Manual edits within 60 seconds collapse into the existing manual_edit version."""
    now = datetime.now(timezone.utc)
    draft = Draft(
        id="draft-1",
        client_id="client-1",
        title="Launch Post",
        current_text="v2 text",
        status="draft",
        writer_name="Maya",
        created_at=now - timedelta(minutes=5),
        updated_at=now - timedelta(seconds=10),
    )
    latest_version = DraftVersion(
        id="ver-2",
        draft_id="draft-1",
        client_id="client-1",
        version_number=2,
        text="v2 text",
        change_type="manual_edit",
        summary="Autosave",
        created_at=now - timedelta(seconds=10),
    )
    draft.versions = [latest_version]

    mock_db = MagicMock()
    mock_db.query.return_value.filter.return_value.first.return_value = draft
    mock_db.query.return_value.filter.return_value.order_by.return_value.first.return_value = latest_version

    client = _override_db(mock_db)
    try:
        resp = client.patch(
            "/clients/client-1/drafts/draft-1",
            json={"current_text": "v2 updated within 60s", "change_type": "manual_edit"},
        )
        assert resp.status_code == 200
        assert latest_version.text == "v2 updated within 60s"
        # Collapsed: no new DraftVersion added
        added_versions = [
            call.args[0]
            for call in mock_db.add.call_args_list
            if isinstance(call.args[0], DraftVersion)
        ]
        assert len(added_versions) == 0
    finally:
        app.dependency_overrides.clear()


def test_restore_creates_new_version() -> None:
    """Restoring an older version appends a new version with change_type='restore'."""
    now = datetime.now(timezone.utc)
    v1 = DraftVersion(
        id="ver-1",
        draft_id="draft-1",
        client_id="client-1",
        version_number=1,
        text="Original text",
        change_type="created",
        summary="Initial",
        created_at=now - timedelta(hours=2),
    )
    v2 = DraftVersion(
        id="ver-2",
        draft_id="draft-1",
        client_id="client-1",
        version_number=2,
        text="Edited text",
        change_type="manual_edit",
        summary="Edit",
        created_at=now - timedelta(hours=1),
    )
    draft = Draft(
        id="draft-1",
        client_id="client-1",
        title="Launch Post",
        current_text="Edited text",
        status="draft",
        created_at=now - timedelta(hours=2),
        updated_at=now - timedelta(hours=1),
    )
    draft.versions = [v1, v2]

    mock_db = MagicMock()
    mock_db.query.return_value.filter.return_value.first.side_effect = [draft, v1]
    mock_db.query.return_value.filter.return_value.scalar.return_value = 2

    client = _override_db(mock_db)
    try:
        resp = client.post("/clients/client-1/drafts/draft-1/versions/1/restore")
        assert resp.status_code == 200
        assert draft.current_text == "Original text"

        added_objs = [call.args[0] for call in mock_db.add.call_args_list]
        new_versions = [o for o in added_objs if isinstance(o, DraftVersion)]
        new_events = [o for o in added_objs if isinstance(o, ActivityEvent)]

        assert len(new_versions) == 1
        assert new_versions[0].version_number == 3
        assert new_versions[0].change_type == "restore"
        assert new_versions[0].text == "Original text"
        assert len(new_events) == 1
        assert new_events[0].event_type == "version_restored"
    finally:
        app.dependency_overrides.clear()


def test_diff_output() -> None:
    """GET /diff returns unified diff and added/removed line counts."""
    now = datetime.now(timezone.utc)
    draft = Draft(
        id="draft-1",
        client_id="client-1",
        title="Launch Post",
        current_text="line1\nline2_new",
        status="draft",
        created_at=now,
        updated_at=now,
    )
    v1 = DraftVersion(
        id="ver-1",
        draft_id="draft-1",
        client_id="client-1",
        version_number=1,
        text="line1\nline2_old",
        change_type="created",
        created_at=now,
    )
    v2 = DraftVersion(
        id="ver-2",
        draft_id="draft-1",
        client_id="client-1",
        version_number=2,
        text="line1\nline2_new",
        change_type="manual_edit",
        created_at=now,
    )

    mock_db = MagicMock()
    mock_db.query.return_value.filter.return_value.first.side_effect = [draft, v1, v2]

    client = _override_db(mock_db)
    try:
        resp = client.get("/clients/client-1/drafts/draft-1/diff?from=1&to=2")
        assert resp.status_code == 200
        data = resp.json()
        assert data["version_a"] == 1
        assert data["version_b"] == 2
        assert data["added_lines"] == 1
        assert data["removed_lines"] == 1
        assert "-line2_old" in data["unified_diff"]
        assert "+line2_new" in data["unified_diff"]
    finally:
        app.dependency_overrides.clear()


@patch("app.routers.workspaces._current_score",return_value=None)
def test_accepting_suggestion_creates_version_and_activity(_score) -> None:
    """PATCH with change_type='accepted_suggestion' always creates a new version and activity event."""
    now = datetime.now(timezone.utc)
    v1 = DraftVersion(
        id="ver-1",
        draft_id="draft-1",
        client_id="client-1",
        version_number=1,
        text="Miracle serum",
        change_type="manual_edit",
        created_at=now - timedelta(seconds=5),
    )
    draft = Draft(
        id="draft-1",
        client_id="client-1",
        title="Serum Copy",
        current_text="Miracle serum",
        status="in_review",
        created_at=now - timedelta(minutes=1),
        updated_at=now - timedelta(seconds=5),
    )
    draft.versions = [v1]

    mock_db = MagicMock()
    mock_db.query.return_value.filter.return_value.first.return_value = draft
    mock_db.query.return_value.filter.return_value.order_by.return_value.first.return_value = v1

    client = _override_db(mock_db)
    try:
        resp = client.patch(
            "/clients/client-1/drafts/draft-1",
            json={
                "current_text": "Effective serum",
                "change_type": "accepted_suggestion",
                "summary": "Replaced miracle with effective",
            },
        )
        assert resp.status_code == 200
        added_objs = [call.args[0] for call in mock_db.add.call_args_list]
        new_versions = [o for o in added_objs if isinstance(o, DraftVersion)]
        new_events = [o for o in added_objs if isinstance(o, ActivityEvent)]

        assert len(new_versions) == 1
        assert new_versions[0].version_number == 2
        assert new_versions[0].change_type == "accepted_suggestion"
        assert len(new_events) == 1
        assert new_events[0].event_type == "accepted_suggestion"
    finally:
        app.dependency_overrides.clear()


@patch("app.routers.workspaces._workspace_scores",return_value=[88,89])
def test_workspace_stats(_scores) -> None:
    """GET /clients/{id}/workspace returns aggregated workspace statistics."""
    now = datetime.now(timezone.utc)
    glow = Client(
        id="client-1",
        name="GlowNest",
        industry="Skincare",
        brand_voice="Friendly",
    )

    mock_db = MagicMock()
    mock_db.query.return_value.filter.return_value.first.return_value = glow
    mock_db.query.return_value.filter.return_value.scalar.side_effect = [
        3,      # drafts_count
        5,      # reviews_count
        88.5,   # avg_score
        now,    # last_activity
    ]
    mock_rule_row = MagicMock(id="rule-1", pattern="miracle", rule_type="banned_word", cnt=4)
    (
        mock_db.query.return_value
        .join.return_value
        .filter.return_value
        .group_by.return_value
        .order_by.return_value
        .limit.return_value
        .all.return_value
    ) = [mock_rule_row]

    client = _override_db(mock_db)
    try:
        resp = client.get("/clients/client-1/workspace")
        assert resp.status_code == 200
        data = resp.json()
        assert data["client_id"] == "client-1"
        assert data["drafts_count"] == 3
        assert data["reviews_count"] == 5
        assert data["avg_score"] == 88.5
        assert len(data["most_violated_rules"]) == 1
        assert data["most_violated_rules"][0]["pattern"] == "miracle"
        assert data["most_violated_rules"][0]["count"] == 4
    finally:
        app.dependency_overrides.clear()
