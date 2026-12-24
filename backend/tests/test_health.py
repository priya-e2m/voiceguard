from fastapi.testclient import TestClient

from app.main import app


def test_health_check() -> None:
    client = TestClient(app)
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_unhandled_errors_keep_production_cors_origin(monkeypatch) -> None:
    monkeypatch.setenv("FRONTEND_ORIGINS", "https://voiceguard.up.railway.app")

    def fail() -> None:
        raise RuntimeError("test error")

    before = len(app.router.routes)
    app.add_api_route("/__test_unhandled_error", fail, methods=["GET"])
    try:
        response = TestClient(app, raise_server_exceptions=False).get(
            "/__test_unhandled_error",
            headers={"Origin": "https://voiceguard.up.railway.app"},
        )
    finally:
        del app.router.routes[before:]

    assert response.status_code == 500
    assert response.headers["access-control-allow-origin"] == "https://voiceguard.up.railway.app"
    assert response.headers["access-control-allow-credentials"] == "true"
