from fastapi import FastAPI, Request, Depends
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.config import get_settings
from app.routers import clients, reviews, suggestions, workspaces

settings = get_settings()

app = FastAPI(
    title="Brand Voice Guardian API",
    version="0.1.0",
    description="AI content reviewer for brand compliance.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    return JSONResponse(
        status_code=500,
        content={"error": "internal_server_error"},
    )


@app.get("/health")
def health_check() -> dict[str, str]:
    return {"status": "ok"}


from app.routers.auth import router as auth_router, get_current_user
from app.routers.settings import router as settings_router
app.include_router(auth_router)
protected=[Depends(get_current_user)]
app.include_router(settings_router, dependencies=protected)
app.include_router(clients.router, dependencies=protected)
app.include_router(reviews.router, dependencies=protected)
app.include_router(suggestions.router, dependencies=protected)
app.include_router(workspaces.router, dependencies=protected)

@app.on_event("startup")
def check_models_on_startup():
    from app.services.gemini_check import check_gemini_models
    check_gemini_models()

@app.get("/data-revision")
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

@app.get("/stats")
def global_stats(user=Depends(get_current_user), db=Depends(__import__("app.database",fromlist=["get_db"]).get_db)):
    from app.database import SessionLocal
    from app.models import Client, Rule, Review
    from sqlalchemy import select
    ids=select(Client.id).where(Client.owner_id==user.id)
    with __import__("contextlib").nullcontext(db) as db:
        return {"clients": db.query(Client).filter(Client.owner_id==user.id).count(),
            "rules": db.query(Rule).filter(Rule.client_id.in_(ids)).count(),
            "reviews": db.query(Review).filter(Review.client_id.in_(ids)).count()}

@app.get("/setup")
def setup_status(user=Depends(get_current_user)):
    from app.services.workspace_setup import read_state
    return read_state(user.id)

@app.post("/setup")
def begin_setup(user=Depends(get_current_user)):
    from app.services.workspace_setup import start_setup
    return start_setup(user.id)

@app.post("/setup/reset")
def reset_setup(user=Depends(get_current_user)):
    from app.services.workspace_setup import start_setup
    return start_setup(user.id,reset=True)

