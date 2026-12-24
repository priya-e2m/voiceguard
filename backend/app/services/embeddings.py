from abc import ABC, abstractmethod
from typing import Sequence

from google import genai
from google.genai import types

from app.config import get_settings


class EmbeddingProvider(ABC):
    """Abstract interface for text embedding providers."""

    @abstractmethod
    def embed_texts(self, texts: Sequence[str]) -> list[list[float]]:
        """Return embedding vectors for a sequence of texts."""

    def embed_query(self, text: str) -> list[float]:
        """Return an embedding vector for a single query string."""
        return self.embed_texts([text])[0]


class GeminiEmbeddingProvider(EmbeddingProvider):
    """Gemini-backed embedding provider using google-genai."""

    def __init__(self, api_key: str | None = None, model: str | None = None, dimension: int | None = None) -> None:
        settings = get_settings()
        self.api_key = api_key or settings.gemini_api_key
        self.model = model or settings.embedding_model
        self.dimension = dimension or settings.embedding_dimension
        self._client = genai.Client(api_key=self.api_key) if self.api_key else None

    def embed_texts(self, texts: Sequence[str]) -> list[list[float]]:
        if not texts:
            return []
        if not self._client:
            raise RuntimeError("GEMINI_API_KEY is not configured for embeddings.")
        # Batch guide chunks into groups of 100. Calling the API once per chunk
        # quickly exhausts the shared per-minute Gemini call allowance.
        from app.rate_limit import gemini_guard
        vectors: list[list[float]] = []
        for offset in range(0, len(texts), 100):
            gemini_guard()
            response = self._client.models.embed_content(
                model=self.model,
                contents=list(texts[offset:offset + 100]),
                config=types.EmbedContentConfig(output_dimensionality=self.dimension),
            )
            embeddings = response.embeddings or []
            expected = min(100, len(texts) - offset)
            if len(embeddings) != expected:
                raise RuntimeError("Gemini returned an unexpected number of embeddings.")
            batch = [list(embedding.values or []) for embedding in embeddings]
            if any(len(vector) != self.dimension for vector in batch):
                raise RuntimeError("Gemini returned an unexpected embedding dimension.")
            vectors.extend(batch)
        return vectors


def get_embedding_provider() -> EmbeddingProvider:
    return GeminiEmbeddingProvider()
