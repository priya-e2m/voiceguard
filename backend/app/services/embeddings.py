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

        vectors: list[list[float]] = []
        for text in texts:
            from app.rate_limit import gemini_guard
            gemini_guard()
            response = self._client.models.embed_content(
                model=self.model,
                contents=text,
                config=types.EmbedContentConfig(output_dimensionality=self.dimension),
            )
            vectors.append(list(response.embeddings[0].values))
        return vectors


def get_embedding_provider() -> EmbeddingProvider:
    return GeminiEmbeddingProvider()
