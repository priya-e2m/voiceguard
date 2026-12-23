"""Run only against a disposable PostgreSQL DB named vg_auth_verify_* ."""
import os
import threading
import time
from unittest.mock import patch
from uuid import uuid4
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import inspect, text
from app.database import SessionLocal, engine
from app.main import app
from app.services.ingestion import ExtractedRuleItem

pytestmark = pytest.mark.skipif(
    not os.getenv("DATABASE_URL", "").split("/")[-1].startswith("vg_auth_verify_"),
    reason="Requires a disposable vg_auth_verify_* database",
)

class Embedder:
    model = "gemini-embedding-001"
    def embed_texts(self, texts):
        return [[1.0] + [0.0]*767 for _ in texts]
    def embed_query(self, text):
        return [1.0] + [0.0]*767

def headers(token):
    return {"Authorization": "Bearer " + token}

def register(client, label):
    r = client.post("/auth/register", json={"name": label,
        "email": f"{label}-{uuid4()}@example.com", "password": "Long-test-password-123"})
    assert r.status_code == 200, r.text
    return r.json()

def make_client(client, h, name):
    r = client.post("/clients", headers=h, json={"name": name, "industry": "Retail", "brand_voice": "Clear"})
    assert r.status_code == 201, r.text
    return r.json()["id"]

def assert_no_rows(bundle):
    # Check direct client references and indirect IDs captured before deletion.
    cid = bundle["client"]["id"]
    with engine.connect() as conn:
        for table in inspect(conn).get_table_names():
            cols = {c["name"] for c in inspect(conn).get_columns(table)}
            if "client_id" in cols:
                assert conn.execute(text(f'SELECT count(*) FROM "{table}" WHERE client_id=:id'), {"id": cid}).scalar() == 0, table
            for key, fk in (("reviews", "review_id"), ("ingestion_jobs", "job_id")):
                ids = [x["id"] for x in bundle.get(key, [])]
                if fk in cols:
                    for id_ in ids:
                        assert conn.execute(text(f'SELECT count(*) FROM "{table}" WHERE "{fk}"=:id'), {"id": id_}).scalar() == 0, table

def test_auth_isolation_and_cascade():
    rule = ExtractedRuleItem(rule_type="banned_word", pattern="miracle", replacement="useful",
                             original_quote="Never use miracle.", severity="error")
    with patch("app.services.ingestion.get_embedding_provider", return_value=Embedder()), \
         patch("app.services.ingestion.extract_hard_rules_with_llm", return_value=[rule]), \
         patch("app.services.review_service.get_embedding_provider", return_value=Embedder()), \
         patch("app.services.review_service.run_ai_review", return_value=([], [])):
        a = TestClient(app)
        b = TestClient(app)
        au = register(a, "A")
        ah = headers(au["access_token"])
        first = make_client(a, ah, "First")
        second = make_client(a, ah, "Second")
        for cid in (first, second):
            r = a.post(f"/clients/{cid}/guides", headers=ah,
                       files={"file": ("guide.md", b"Never use miracle. Use clear language.", "text/markdown")})
            assert r.status_code == 202, r.text
            for n in range(10 if cid == first else 1):
                r = a.post(f"/clients/{cid}/drafts", headers=ah,
                           json={"title": f"Draft {n}", "current_text": "A miracle product"})
                assert r.status_code == 201, r.text
            did = r.json()["id"]
            r = a.post(f"/clients/{cid}/drafts/{did}/review", headers=ah)
            assert r.status_code == 201, r.text
        assert a.post("/auth/logout").status_code == 200
        bu = register(b, "B")
        bh = headers(bu["access_token"])
        assert b.get("/clients", headers=bh).json() == []
        assert b.get("/settings/clients", headers=bh).json() == []
        assert b.get("/stats", headers=bh).json() == {"clients": 0, "rules": 0, "reviews": 0}
        for suffix in ("", "/workspace", "/drafts", "/activity", "/rules", "/guides", "/export"):
            assert b.get(f"/clients/{first}{suffix}", headers=bh).status_code == 404, suffix
        assert b.post(f"/clients/{first}/retrieval-test", headers=bh, json={"query": "clear"}).status_code == 404
        assert b.patch(f"/clients/{first}", headers=bh, json={"name": "Changed"}).status_code == 404
        assert b.delete(f"/clients/{first}", headers=bh).status_code == 404
        assert b.get("/data-revision", headers=bh).status_code == 200
        assert b.get("/auth/me", headers=headers("invalid")).status_code == 401
        # Log back in and verify the full backup and counts.
        r = a.post("/auth/login", json={"email": au["user"]["email"], "password": "Long-test-password-123"})
        assert r.status_code == 200
        ah = headers(r.json()["access_token"])
        bundle = a.get(f"/clients/{first}/export", headers=ah).json()
        counts = a.get(f"/clients/{first}/deletion-counts", headers=ah).json()
        assert counts["drafts"] == len(bundle["drafts"]) == 10
        assert counts["guide_chunks"] > 0
        rows = a.get("/settings/clients", headers=ah).json()
        assert sum(x["reviews_count"] for x in rows) == a.get("/stats", headers=ah).json()["reviews"]
        assert a.delete(f"/clients/{first}", headers=ah).status_code == 200
        assert_no_rows(bundle)
        assert a.get(f"/clients/{first}/guides", headers=ah).status_code == 404
        with SessionLocal() as db:
            remaining = db.execute(text("SELECT count(*) FROM guide_chunks WHERE client_id=:id"), {"id": first}).scalar()
            assert remaining == 0
        second_bundle = a.get(f"/clients/{second}/export", headers=ah).json()
        backup = a.get("/settings/export", headers=ah).json()
        imported = b.post("/settings/import", headers=bh, json=backup)
        assert imported.status_code == 200, imported.text
        assert len(b.get("/clients", headers=bh).json()) == 1
        assert a.delete("/auth/me", headers=ah).status_code == 200
        assert_no_rows(second_bundle)
        assert a.get("/auth/me", headers=ah).status_code == 401
        assert b.delete("/auth/me", headers=bh).status_code == 200

def test_delete_during_ingestion():
    entered, release = threading.Event(), threading.Event()
    class SlowEmbedder(Embedder):
        def embed_texts(self, texts):
            entered.set()
            assert release.wait(10)
            return super().embed_texts(texts)
    a = TestClient(app)
    u = register(a, "Slow")
    h = headers(u["access_token"])
    cid = make_client(a, h, "Slow client")
    results = {}
    with patch("app.services.ingestion.get_embedding_provider", return_value=SlowEmbedder()), \
         patch("app.services.ingestion.extract_hard_rules_with_llm", return_value=[]):
        def upload():
            results["upload"] = a.post(f"/clients/{cid}/guides", headers=h,
                files={"file": ("guide.md", b"Use clear language.", "text/markdown")})
        def delete():
            results["delete"] = a.delete(f"/clients/{cid}", headers=h)
        worker = threading.Thread(target=upload)
        worker.start()
        assert entered.wait(10)
        bundle = a.get(f"/clients/{cid}/export", headers=h).json()
        deleter = threading.Thread(target=delete)
        deleter.start()
        from app.services import operations
        deadline = time.monotonic() + 5
        while cid not in operations._deleting and time.monotonic() < deadline:
            time.sleep(.01)
        assert cid in operations._deleting
        release.set()
        worker.join(10)
        deleter.join(10)
        assert not worker.is_alive() and not deleter.is_alive()
        assert results["delete"].status_code == 200, results["delete"].text
        assert_no_rows(bundle)
    assert a.delete("/auth/me", headers=h).status_code == 200

def test_login_rate_limit():
    a = TestClient(app)
    u = register(a, "Rate")
    credentials = {"email": u["user"]["email"], "password": "Wrong-password-123"}
    for _ in range(5):
        assert a.post("/auth/login", json=credentials).status_code == 401
    assert a.post("/auth/login", json=credentials).status_code == 429
    assert a.delete("/auth/me", headers=headers(u["access_token"])).status_code == 200

def test_logout_password_and_session_revocation():
    a = TestClient(app)
    u = register(a, "Session")
    old = headers(u["access_token"])
    assert a.post("/auth/logout").status_code == 200
    assert a.get("/auth/me", headers=old).status_code == 401
    r = a.post("/auth/login", json={"email":u["user"]["email"], "password":"Long-test-password-123"})
    assert r.status_code == 200
    h = headers(r.json()["access_token"])
    r = a.patch("/auth/password", headers=h, json={"current_password":"Long-test-password-123",
                                                    "new_password":"New-test-password-456"})
    assert r.status_code == 200, r.text
    assert a.get("/auth/me", headers=h).status_code == 401
    assert a.delete("/auth/me", headers=headers(r.json()["access_token"])).status_code == 200
