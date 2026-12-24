import asyncio
import os
import logging
import time
from collections import deque
from threading import Lock
from fastapi import APIRouter, FastAPI, Request, Depends, HTTPException
from sqlalchemy import text
from app.database import get_db, request_db_metrics
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.config import get_settings
from app.routers import assistant, clients, reviews, suggestions, workspaces
from app.auth.jwt import get_current_user
from app.rate_limit import enforce, cleanup_loop, consume, client_ip

settings = get_settings()
logger = logging.getLogger("voiceguard.performance")
_recent_requests = deque(maxlen=200)
_request_count = 0
_request_metrics_lock = Lock()

app = FastAPI(
    title="Brand Voice Guardian API",
    version="0.1.0",
    description="AI content reviewer for brand compliance.",
    docs_url=None, redoc_url=None, openapi_url=None,
)

class UploadLimit:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["method"] != "POST" or not scope["path"].endswith("/guides"):
            return await self.app(scope, receive, send)
        chunks = bytearray()
        while True:
            message = await receive()
            if message["type"] == "http.disconnect":
                return
            chunks.extend(message.get("body", b""))
            if len(chunks) > 1048576 + 16384:
                return await JSONResponse({"detail":"Upload exceeds 1 MB"}, status_code=413)(scope, receive, send)
            if not message.get("more_body", False):
                break
        sent = False
        async def replay():
            nonlocal sent
            if not sent:
                sent = True
                return {"type":"http.request","body":bytes(chunks),"more_body":False}
            return await receive()
        await self.app(scope, replay, send)

app.add_middleware(UploadLimit)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    global _request_count
    metrics = {"queries": 0, "db_ms": 0.0}
    token = request_db_metrics.set(metrics)
    started = time.perf_counter()
    try:
        response = await call_next(request)
    finally:
        total_ms = (time.perf_counter() - started) * 1000
        request_db_metrics.reset(token)
    record = {"method": request.method, "path": request.url.path,
              "status": response.status_code, "total_ms": round(total_ms, 2),
              "queries": metrics["queries"], "db_ms": round(metrics["db_ms"], 2)}
    with _request_metrics_lock:
        _recent_requests.append(record)
        _request_count += 1
        report_slowest = _request_count % 20 == 0
        slowest = sorted(_recent_requests, key=lambda item: item["total_ms"], reverse=True)[:20] if report_slowest else []
    logger.info("request_timing %s", record)
    if slowest:
        logger.info("slowest_recent_requests %s", slowest)
    if response.status_code == 401:
        try:
            await asyncio.to_thread(consume, "ip:" + client_ip(request), [(os.getenv("RATE_IP_MINUTE","30"),60)])
        except HTTPException as exc:
            response = JSONResponse(exc.detail, status_code=429, headers=exc.headers)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    return response

@app.exception_handler(HTTPException)
async def http_error(request, exc):
    if exc.status_code == 429 and isinstance(exc.detail, dict):
        return JSONResponse(exc.detail, status_code=429, headers=exc.headers)
    return JSONResponse({"detail":exc.detail}, status_code=exc.status_code, headers=exc.headers)

@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    logger.exception("Unhandled API error on %s %s", request.method, request.url.path)
    origin = request.headers.get("origin")
    allowed_origins = [
        value.strip()
        for value in os.getenv("FRONTEND_ORIGINS", settings.cors_origins).split(",")
        if value.strip() and value.strip() != "*"
    ]
    headers = {}
    if origin and origin in allowed_origins:
        # ServerErrorMiddleware creates unhandled 500 responses outside the
        # normal CORSMiddleware stack, so echo the configured origin here too.
        headers = {
            "Access-Control-Allow-Origin": origin,
            "Access-Control-Allow-Credentials": "true",
            "Vary": "Origin",
        }
    return JSONResponse(
        status_code=500,
        content={"error": "internal_server_error"},
        headers=headers,
    )


@app.get("/health")
def health_check(request: Request) -> dict[str, str]:
    return {"status": "ok"}


@app.get("/health/db")
def database_health() -> dict[str, object]:
    """Explicit database probe for operators; the liveness check stays DB-free."""
    import time
    from app.database import engine
    started = time.perf_counter()
    with engine.connect() as connection:
        connection.execute(text("SELECT 1"))
    return {"status": "ok", "database_ms": round((time.perf_counter() - started) * 1000, 2)}


from app.routers.settings import router as settings_router
protected=[Depends(get_current_user), Depends(enforce)]
app.include_router(settings_router, dependencies=protected)
app.include_router(clients.router, dependencies=protected)
app.include_router(reviews.router, dependencies=protected)
app.include_router(suggestions.router, dependencies=protected)
app.include_router(workspaces.router, dependencies=protected)
app.include_router(assistant.router, dependencies=protected)

@app.on_event("startup")
async def check_models_on_startup():
    # Provider checks are useful diagnostics, but must not delay the API boot.
    from app.services.gemini_check import check_gemini_models
    asyncio.create_task(asyncio.to_thread(check_gemini_models))

@app.on_event("startup")
async def start_cleanup():
    app.state.cleanup = asyncio.create_task(cleanup_loop())

@app.on_event("shutdown")
async def stop_cleanup():
    app.state.cleanup.cancel()

private = APIRouter(dependencies=protected)

@private.delete("/account")
def delete_account(user=Depends(get_current_user), db=Depends(get_db)):
    # The verified subject is the only permitted deletion target.
    db.execute(text("delete from auth.users where id=cast(:id as uuid)"), {"id":user.id})
    db.commit()
    return {"ok":True}

@private.get("/data-revision")
def data_revision(user=Depends(get_current_user), db=Depends(__import__("app.database",fromlist=["get_db"]).get_db)):
    from sqlalchemy import text
    import hashlib
    owned = "SELECT id FROM clients WHERE owner_id=:owner"
    reviews = f"SELECT id FROM reviews WHERE client_id IN ({owned})"
    jobs = f"SELECT id FROM ingestion_jobs WHERE client_id IN ({owned})"
    sources = [
        ("clients", "owner_id=:owner", "id,name,industry,brand_voice,archived,max_length"),
        ("brand_guides", f"client_id IN ({owned})", "id,status,is_active,version,embedding_model,embedding_dim"),
        ("guide_chunks", f"client_id IN ({owned})", "id,guide_id,section,content"),
        ("rules", f"client_id IN ({owned})", "id,guide_id,rule_type,pattern,replacement,severity"),
        ("drafts", f"client_id IN ({owned})", "id,title,status,updated_at"),
        ("draft_versions", f"client_id IN ({owned})", "id,draft_id,version_number,created_at"),
        ("reviews", f"client_id IN ({owned})", "id,status,created_at,finalized_at"),
        ("suggestions", f"review_id IN ({reviews})", "id,review_id,status"),
        ("rewrites", f"review_id IN ({reviews})", "id,review_id,created_at"),
        ("activity_events", f"client_id IN ({owned})", "id,created_at"),
        ("chat_sessions", f"client_id IN ({owned}) AND owner_id=:owner", "id,title,progress,updated_at"),
        ("chat_messages", f"client_id IN ({owned}) AND owner_id=:owner", "id,session_id,role,content,verification,feedback,created_at"),
        ("ingestion_jobs", f"client_id IN ({owned})", "id,status,overall_progress,finished_at"),
        ("ingestion_steps", f"job_id IN ({jobs})", "id,job_id,status,finished_at"),
    ]
    unions = [
        f"SELECT '{table}' AS table_name, count(*) AS row_count, "
        f"coalesce(sum(hashtext(concat_ws('|',{columns}))::bigint),0) AS fingerprint "
        f"FROM public.{table} WHERE {where}"
        for table, where, columns in sources
    ]
    rows = db.execute(text(" UNION ALL ".join(unions)), {"owner": user.id}).all()
    return hashlib.sha256("|".join(f"{row.table_name}:{row.row_count}:{row.fingerprint}" for row in rows).encode()).hexdigest()

@private.get("/stats")
def global_stats(user=Depends(get_current_user), db=Depends(__import__("app.database",fromlist=["get_db"]).get_db)):
    from app.database import SessionLocal
    from app.models import Client, Rule, Review
    from sqlalchemy import select
    ids=select(Client.id).where(Client.owner_id==user.id)
    with __import__("contextlib").nullcontext(db) as db:
        return {"clients": db.query(Client).filter(Client.owner_id==user.id).count(),
            "rules": db.query(Rule).filter(Rule.client_id.in_(ids)).count(),
            "reviews": db.query(Review).filter(Review.client_id.in_(ids)).count()}

@private.get("/setup")
def setup_status(user=Depends(get_current_user)):
    from app.services.workspace_setup import read_state
    return read_state(user.id)

@private.post("/setup")
def begin_setup(user=Depends(get_current_user)):
    from app.services.workspace_setup import start_setup
    return start_setup(user.id)

@private.post("/setup/reset")
def reset_setup(user=Depends(get_current_user)):
    from app.services.workspace_setup import start_setup
    return start_setup(user.id,reset=True)

app.include_router(private)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[x.strip() for x in os.getenv("FRONTEND_ORIGINS", settings.cors_origins).split(",") if x.strip() and x.strip() != "*"],
    allow_credentials=True,
    allow_methods=["GET","POST","PATCH","DELETE","OPTIONS"],
    allow_headers=["Authorization","Content-Type"],
    expose_headers=["Retry-After","X-RateLimit-Limit","X-RateLimit-Remaining","X-RateLimit-Reset"],
)

