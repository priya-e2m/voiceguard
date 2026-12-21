from fastapi import FastAPI, Request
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
        content={"error": "internal_server_error", "detail": str(exc)},
    )


@app.get("/health")
def health_check() -> dict[str, str]:
    return {"status": "ok"}


app.include_router(clients.router)
app.include_router(reviews.router)
app.include_router(suggestions.router)
app.include_router(workspaces.router)
