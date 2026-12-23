"""Boot-time Gemini connectivity checks using synthetic text only."""
import logging
from google import genai
from google.genai import types
from app.config import get_settings

log = logging.getLogger("uvicorn.error")

def check_gemini_models() -> None:
    settings = get_settings()
    if not settings.gemini_api_key:
        log.warning("Gemini self-check skipped: GEMINI_API_KEY missing")
        return
    client = genai.Client(api_key=settings.gemini_api_key,
                          http_options=types.HttpOptions(timeout=15000))
    for model, kind in [(settings.llm_model, "generation"),
                        (settings.embedding_model, "embedding")]:
        if not model:
            continue
        try:
            if kind == "generation":
                result = client.models.generate_content(model=model, contents="Reply OK.",
                    config=types.GenerateContentConfig(max_output_tokens=64, temperature=0.2))
                if not result.text:
                    raise ValueError("Empty generation")
            else:
                result = client.models.embed_content(model=model, contents="Sample text.",
                    config=types.EmbedContentConfig(output_dimensionality=settings.embedding_dimension))
                if len(result.embeddings[0].values) != settings.embedding_dimension:
                    raise ValueError("Unexpected embedding dimension")
            log.info("Gemini self-check usable: %s (%s)", model, kind)
        except Exception as exc:
            log.warning("Gemini self-check unavailable: %s (%s, %s)", model, kind, type(exc).__name__)

