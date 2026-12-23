import time
from uuid import uuid4

import jwt
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.auth.jwt import verify_token
from app.database import Base, get_db
from app.main import app
from app import rate_limit


@pytest.fixture
def security(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_JWT_MODE", "hs256")
    monkeypatch.setenv("SUPABASE_JWT_SECRET", "test-only-secret-" * 5)
    engine = create_engine("sqlite://", connect_args={"check_same_thread":False}, poolclass=StaticPool)
    @event.listens_for(engine, "connect")
    def foreign_keys(connection, _):
        connection.execute("PRAGMA foreign_keys=ON")
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine)
    def db():
        with factory() as session:
            yield session
    class Store:
        def consume(self, key, limit, seconds):
            return True, limit-1, seconds
        def cleanup(self):
            pass
    monkeypatch.setattr(rate_limit, "store", Store())
    app.dependency_overrides[get_db] = db
    yield TestClient(app)
    app.dependency_overrides.pop(get_db, None)
    engine.dispose()


def token(uid=None, **changes):
    claims = {"sub":str(uid or uuid4()), "email":"test@example.com", "role":"authenticated",
              "iss":"https://example.supabase.co/auth/v1", "aud":"authenticated", "exp":int(time.time())+300}
    claims.update(changes)
    return jwt.encode(claims, "test-only-secret-"*5, algorithm="HS256")


def headers(t):
    return {"Authorization":"Bearer "+t}


def test_every_route_requires_token(security):
    for route in app.routes:
        path = route.path
        if path == "/health":
            continue
        import re
        path = re.sub(r"{[^}]+}", str(uuid4()), path)
        for method in route.methods - {"HEAD", "OPTIONS"}:
            r = security.request(method, path)
            assert r.status_code == 401, (method, path, r.status_code)
            assert r.headers["www-authenticate"] == "Bearer"


def test_invalid_claims_and_algorithms(security):
    for t in [token(exp=1), token(aud="other"), token(iss="https://other.example"),
              token(role="service_role"),
              jwt.encode({"sub":"x"}, key="", algorithm="none"),
              jwt.encode({"sub":"x"}, key="wrong-secret"*5, algorithm="HS256")]:
        assert security.get("/stats", headers=headers(t)).status_code == 401
    original = token().split(".")
    original[1] = jwt.api_jws.base64url_encode(b'{"sub":"changed"}').decode()
    assert security.get("/stats", headers=headers(".".join(original))).status_code == 401


def test_client_isolation(security):
    a, b = headers(token()), headers(token())
    r = security.post("/clients", headers=a, json={"name":"Private","industry":"Retail","brand_voice":"Clear"})
    assert r.status_code == 201, r.text
    cid = r.json()["id"]
    assert security.get("/clients", headers=b).json() == []
    for method, path, body in [
        ("GET",f"/clients/{cid}",None), ("PATCH",f"/clients/{cid}",{"name":"Changed"}),
        ("DELETE",f"/clients/{cid}",None), ("GET",f"/clients/{cid}/guides/{uuid4()}/chunks",None),
        ("POST",f"/clients/{cid}/retrieval-test",{"query":"test"}),
    ]:
        assert security.request(method,path,headers=b,json=body).status_code == 404
    assert security.post(f"/clients/{cid}/guides",headers=b,
        files={"file":("guide.md",b"# Guide","text/markdown")}).status_code == 404


def test_upload_rejects_oversize_and_disguised_pdf(security):
    h = headers(token())
    cid = security.post("/clients",headers=h,json={"name":"Files","industry":"Retail","brand_voice":"Clear"}).json()["id"]
    path = f"/clients/{cid}/guides"
    assert security.post(path,headers=h,files={"file":("big.md",b"x"*1048577,"text/markdown")}).status_code == 413
    assert security.post(path,headers=h,files={"file":("fake.md",b"%PDF-1.7\ncontent","text/markdown")}).status_code == 415
    assert security.post(path,headers=h,files={"file":("file.pdf",b"hello","application/pdf")}).status_code == 415


def test_rate_limit_and_fail_open(security, monkeypatch):
    class Store:
        count = 0
        def consume(self, key, limit, seconds):
            self.count += 1
            return self.count <= limit, max(0, limit-self.count), seconds
    monkeypatch.setattr(rate_limit, "store", Store())
    monkeypatch.setenv("RATE_USER_MINUTE", "2")
    h = headers(token())
    assert security.get("/clients",headers=h).status_code == 200
    assert security.get("/clients",headers=h).status_code == 200
    r = security.get("/clients",headers=h)
    assert r.status_code == 429 and int(r.headers["retry-after"]) > 0
    assert r.json()["error"] == "rate_limited"
    class Broken:
        def consume(self, *args):
            raise RuntimeError()
    monkeypatch.setattr(rate_limit, "store", Broken())
    assert security.get("/clients",headers=h).status_code == 200
    assert security.get("/clients").status_code == 401


def test_jwks_signature_and_algorithm_confusion(monkeypatch):
    from cryptography.hazmat.primitives.asymmetric import rsa
    from app.auth import jwt as verifier
    private = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    public = jwt.algorithms.RSAAlgorithm.to_jwk(private.public_key(), as_dict=True)
    public.update(kid="key1", alg="RS256", use="sig")
    class Reply:
        def raise_for_status(self): pass
        def json(self): return {"keys":[public]}
    monkeypatch.setattr(verifier.httpx, "get", lambda *a, **kw: Reply())
    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_JWT_MODE", "jwks")
    monkeypatch.setattr(verifier, "_expires", 0)
    claims = {"sub":str(uuid4()),"role":"authenticated","aud":"authenticated",
              "iss":"https://example.supabase.co/auth/v1","exp":int(time.time())+300}
    signed = jwt.encode(claims, private, algorithm="RS256", headers={"kid":"key1"})
    assert verify_token(signed).id == claims["sub"]
    forged = jwt.encode(claims, b"public-looking-key-material"*3, algorithm="HS256", headers={"kid":"key1"})
    with pytest.raises(ValueError):
        verify_token(forged)


def test_postgres_atomic_counter():
    import os
    from concurrent.futures import ThreadPoolExecutor
    from sqlalchemy import text
    from app.database import engine
    if os.getenv("TEST_RATE_LIMIT_POSTGRES") != "1" or not engine.url.database.startswith("vg_security_test_"):
        pytest.skip("Requires a disposable migrated vg_security_test_* PostgreSQL database")
    key = "test:" + str(uuid4())
    store = rate_limit.PostgresRateLimitStore()
    try:
        with ThreadPoolExecutor(max_workers=20) as pool:
            results = list(pool.map(lambda _: store.consume(key, 20, 60), range(20)))
        assert all(r[0] for r in results)
        assert not store.consume(key, 20, 60)[0]
        with engine.connect() as conn:
            assert conn.execute(text("select sum(count) from rate_limits where key=:key"), {"key":key}).scalar_one() == 20
    finally:
        with engine.begin() as conn:
            conn.execute(text("delete from rate_limits where key=:key"), {"key":key})


def test_postgres_rls_and_cascade():
    import os
    from sqlalchemy import text
    from app.database import engine
    if os.getenv("TEST_RATE_LIMIT_POSTGRES") != "1" or not (engine.url.database or "").startswith("vg_security_test_"):
        pytest.skip("Requires a disposable migrated vg_security_test_* PostgreSQL database")
    a,b,ca,cb,da,db = [str(uuid4()) for _ in range(6)]
    with engine.connect() as conn:
        transaction = conn.begin()
        try:
            for uid in (a,b):
                conn.execute(text("insert into auth.users(id) values (:id)"), {"id":uid})
            for cid,uid in ((ca,a),(cb,b)):
                conn.execute(text("""insert into clients(id,owner_id,name,industry,brand_voice,archived,created_at)
                    values (:id,:uid,:id,'Retail','Clear',false,now())"""), {"id":cid,"uid":uid})
            for did,cid in ((da,ca),(db,cb)):
                conn.execute(text("""insert into drafts(id,client_id,title,current_text,status,created_at,updated_at)
                    values (:id,:cid,'Draft','Text','draft',now(),now())"""), {"id":did,"cid":cid})
            conn.execute(text("grant select on clients, drafts to authenticated"))
            conn.execute(text("set local role authenticated"))
            conn.execute(text("select set_config('request.jwt.claim.sub',:id,true)"), {"id":a})
            assert [str(r[0]) for r in conn.execute(text("select id from clients where id in (cast(:a as uuid),cast(:b as uuid))"), {"a":ca,"b":cb})] == [ca]
            assert [str(r[0]) for r in conn.execute(text("select id from drafts where id in (cast(:a as uuid),cast(:b as uuid))"), {"a":da,"b":db})] == [da]
            conn.execute(text("reset role"))
            conn.execute(text("delete from auth.users where id=cast(:id as uuid)"), {"id":a})
            assert conn.execute(text("select count(*) from clients where id=cast(:id as uuid)"), {"id":ca}).scalar_one() == 0
            assert conn.execute(text("select count(*) from drafts where id=cast(:id as uuid)"), {"id":da}).scalar_one() == 0
            assert conn.execute(text("select count(*) from clients where id=cast(:id as uuid)"), {"id":cb}).scalar_one() == 1
            assert conn.execute(text("select count(*) from pg_tables where schemaname='public' and not rowsecurity")).scalar_one() == 0
        finally:
            transaction.rollback()


def test_postgres_api_isolation_and_review_limit(monkeypatch):
    import os
    from sqlalchemy import text
    from app.database import engine
    if os.getenv("TEST_RATE_LIMIT_POSTGRES") != "1" or not (engine.url.database or "").startswith("vg_security_test_"):
        pytest.skip("Requires a disposable migrated vg_security_test_* PostgreSQL database")
    monkeypatch.setenv("SUPABASE_URL","https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_JWT_MODE","hs256")
    monkeypatch.setenv("SUPABASE_JWT_SECRET","test-only-secret-"*5)
    monkeypatch.setenv("RATE_REVIEW_MINUTE","2")
    a,b = str(uuid4()),str(uuid4())
    with engine.begin() as conn:
        for uid in (a,b):
            conn.execute(text("insert into auth.users(id) values (:id)"),{"id":uid})
    try:
        client = TestClient(app)
        ha,hb = headers(token(a)),headers(token(b))
        assert client.get("/clients").status_code == 401
        created = client.post("/clients",headers=ha,json={"name":"Integration","industry":"Retail","brand_voice":"Clear"})
        assert created.status_code == 201, created.text
        cid = created.json()["id"]
        assert client.get(f"/clients/{cid}",headers=hb).status_code == 404
        assert client.post(f"/clients/{cid}/guides",headers=hb,
            files={"file":("guide.md",b"# Guide","text/markdown")}).status_code == 404
        payload = {"client_id":cid,"draft":"A draft"}
        for _ in range(2):
            r = client.post("/reviews",headers=ha,json=payload)
            assert r.status_code == 201, r.text
        limited = client.post("/reviews",headers=ha,json=payload)
        assert limited.status_code == 429 and int(limited.headers["retry-after"]) > 0
        assert client.get("/clients",headers=hb).json() == []
        forged = token(a).split(".")
        forged[1] = jwt.api_jws.base64url_encode(b'{"sub":"tampered"}').decode()
        assert client.get("/clients",headers=headers(".".join(forged))).status_code == 401
    finally:
        with engine.begin() as conn:
            for uid in (a,b):
                conn.execute(text("delete from auth.users where id=cast(:id as uuid)"),{"id":uid})
                conn.execute(text("delete from rate_limits where key like :prefix"),{"prefix":"user:"+uid+":%"})
