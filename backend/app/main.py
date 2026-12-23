import asyncio
import os
from fastapi import APIRouter, FastAPI, Request, Depends, HTTPException
from sqlalchemy import text
from app.database import get_db
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.config import get_settings
from app.routers import clients, reviews, suggestions, workspaces
from app.auth.jwt import get_current_user
from app.rate_limit import enforce, cleanup_loop, consume, client_ip

settings = get_settings()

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
    response = await call_next(request)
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
    return JSONResponse(
        status_code=500,
        content={"error": "internal_server_error"},
    )


@app.get("/health")
def health_check(request: Request) -> dict[str, str]:
    consume("ip:" + client_ip(request), [(os.getenv("RATE_IP_MINUTE","30"),60)])
    return {"status": "ok"}


from app.routers.settings import router as settings_router
protected=[Depends(get_current_user), Depends(enforce)]
app.include_router(settings_router, dependencies=protected)
app.include_router(clients.router, dependencies=protected)
app.include_router(reviews.router, dependencies=protected)
app.include_router(suggestions.router, dependencies=protected)
app.include_router(workspaces.router, dependencies=protected)

@app.on_event("startup")
def check_models_on_startup():
    from app.services.gemini_check import check_gemini_models
    check_gemini_models()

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
    from app.database import SessionLocal
    from app.models import Client, BrandGuide, Draft, DraftVersion, Review, Suggestion, Rule, GuideChunk, ActivityEvent, IngestionJob, IngestionStep
    from sqlalchemy import text
    import hashlib
    direct = ["brand_guides","drafts","draft_versions","reviews","rules","guide_chunks","activity_events","ingestion_jobs"]
    owned="SELECT id FROM clients WHERE owner_id=:owner"
    filters={table:f"t.client_id IN ({owned})" for table in direct}
    filters["clients"]="t.owner_id=:owner"
    for table in ("suggestions","rewrites"):
        filters[table]=f"t.review_id IN (SELECT id FROM reviews WHERE client_id IN ({owned}))"
    filters["ingestion_steps"]=f"t.job_id IN (SELECT id FROM ingestion_jobs WHERE client_id IN ({owned}))"
    with __import__("contextlib").nullcontext(db) as db:
        # Row content hashes also cover updates to tables without updated_at.
        parts = []
        for table,where in filters.items():
            parts.append(str(db.execute(text(f"SELECT count(*), coalesce(sum(hashtext(row_to_json(t)::text)::bigint),0) FROM {table} t WHERE {where}"),{"owner":user.id}).one()))
    return hashlib.sha256("|".join(parts).encode()).hexdigest()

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

