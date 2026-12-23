from abc import ABC, abstractmethod
from dataclasses import dataclass
import json
from typing import Sequence

from google import genai
from google.genai import types
import httpx
from pydantic import BaseModel, Field, ValidationError

from app.config import get_settings

SYSTEM_PROMPT = (
    "You are a brand compliance reviewer. Use ONLY the provided client's guidelines. "
    "Do not invent rules. Quote the guideline exactly. Return valid JSON only."
)


class AISuggestionItem(BaseModel):
    sentence: str = Field(..., min_length=1)
    rule_quote: str = Field(..., min_length=1)
    issue_type: str = Field(..., min_length=1)
    explanation: str = Field(..., min_length=1)
    suggested_fix: str = Field(..., min_length=1)


class AIReviewPayload(BaseModel):
    suggestions: list[AISuggestionItem] = Field(default_factory=list)


@dataclass
class ValidatedAISuggestion:
    source: str
    issue_type: str
    start_offset: int
    end_offset: int
    original_text: str
    rule_quote: str
    explanation: str
    suggested_fix: str


class AIReviewerProvider(ABC):
    """Abstract interface for AI brand compliance review."""

    @abstractmethod
    def generate_review_json(self, draft: str, guidelines: Sequence[str]) -> str:
        """Return raw JSON string matching AIReviewPayload."""


class GeminiAIReviewerProvider(AIReviewerProvider):
    """Gemini-backed AI reviewer using google-genai."""

    def __init__(self, api_key: str | None = None, model: str | None = None) -> None:
        settings = get_settings()
        self.api_key = api_key or settings.gemini_api_key
        self.model = model or settings.llm_model
        self._client = genai.Client(api_key=self.api_key) if self.api_key else None

    def generate_review_json(self, draft: str, guidelines: Sequence[str]) -> str:
        if not self._client:
            raise RuntimeError("GEMINI_API_KEY is not configured for AI review.")

        guidelines_block = "\n\n---\n\n".join(guidelines)
        user_prompt = (
            f"{SYSTEM_PROMPT}\n\n"
            f"CLIENT GUIDELINES:\n{guidelines_block}\n\n"
            f"DRAFT TO REVIEW:\n{draft}\n\n"
            "Return JSON with shape: "
            '{"suggestions": [{"sentence": "...", "rule_quote": "...", "issue_type": "...", '
            '"explanation": "...", "suggested_fix": "..."}]}'
        )
        from app.rate_limit import gemini_guard
        gemini_guard()
        response = self._client.models.generate_content(
            model=self.model,
            contents=user_prompt,
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                response_schema=AIReviewPayload,
                temperature=0.2,
            ),
        )
        return response.text or "{}"


class OllamaAIReviewerProvider(AIReviewerProvider):
    """Ollama-backed AI reviewer calling local/remote Ollama /api/chat."""

    def __init__(self, base_url: str | None = None, model: str | None = None) -> None:
        settings = get_settings()
        self.base_url = (base_url or settings.ollama_base_url).rstrip("/")
        self.model = model or settings.ollama_model

    def generate_review_json(self, draft: str, guidelines: Sequence[str]) -> str:
        guidelines_block = "\n\n---\n\n".join(guidelines)
        user_prompt = (
            f"{SYSTEM_PROMPT}\n\n"
            f"CLIENT GUIDELINES:\n{guidelines_block}\n\n"
            f"DRAFT TO REVIEW:\n{draft}\n\n"
            "Return JSON with shape: "
            '{"suggestions": [{"sentence": "...", "rule_quote": "...", "issue_type": "...", '
            '"explanation": "...", "suggested_fix": "..."}]}'
        )
        response = httpx.post(
            f"{self.base_url}/api/chat",
            json={
                "model": self.model,
                "messages": [{"role": "user", "content": user_prompt}],
                "format": "json",
                "stream": False,
                "options": {"temperature": 0.0},
            },
            timeout=60.0,
        )
        response.raise_for_status()
        data = response.json()
        return data.get("message", {}).get("content", "{}")


class MockAIReviewer(AIReviewerProvider):
    """Conservative demonstration checks using quoted guide lines."""
    def generate_review_json(self, draft: str, guidelines: Sequence[str]) -> str:
        import re
        suggestions = []
        for match in re.finditer(r"[^.!?]+[.!?]?", draft):
            sentence = match.group().strip()
            if not sentence or not re.search(r"\b(guarantee\w*|miracle|overnight|buy now|limited time)\b", sentence, re.I):
                continue
            quote = next((line.strip() for chunk in guidelines for line in chunk.splitlines()
                          if len(line.strip()) > 15 and re.search(r"claim|tone|avoid|never|promise", line, re.I)), "")
            if quote:
                suggestions.append(dict(sentence=sentence, rule_quote=quote, issue_type="demo_claim",
                    explanation="Demo reviewer flagged a possible unsupported claim.",
                    suggested_fix="Explore the benefits in your daily routine."))
        return json.dumps({"suggestions": suggestions})


def get_ai_reviewer_provider() -> AIReviewerProvider:
    settings = get_settings()
    if settings.llm_provider.lower() == "ollama":
        return OllamaAIReviewerProvider()
    return GeminiAIReviewerProvider()


def run_ai_review(
    draft: str,
    chunks: Sequence[str],
    guide_raw_text: str,
    provider: AIReviewerProvider | None = None,
) -> tuple[list[ValidatedAISuggestion], list[str]]:
    """Run AI review with 1 retry on invalid JSON and strict citation/offset validation."""
    reviewer = provider or get_ai_reviewer_provider()
    warnings: list[str] = []

    if not chunks:
        return [], warnings

    payload: AIReviewPayload | None = None
    providers = [reviewer]
    settings = get_settings()
    if isinstance(reviewer, GeminiAIReviewerProvider) and settings.llm_model_fallback:
        providers.append(GeminiAIReviewerProvider(model=settings.llm_model_fallback))
    unavailable = False
    for candidate in providers:
        for attempt in range(2):
            try:
                raw_json = candidate.generate_review_json(draft=draft, guidelines=chunks)
                payload = AIReviewPayload.model_validate_json(raw_json)
                break
            except (json.JSONDecodeError, ValidationError, TypeError, ValueError):
                continue
            except __import__("fastapi").HTTPException:
                raise
            except Exception as exc:
                code = getattr(exc, "code", None) or getattr(getattr(exc, "response", None), "status_code", None)
                if code == 429 or isinstance(code, int) and 500 <= code <= 599:
                    unavailable = True
                    break
                raise
        if payload is not None or unavailable:
            break

    if payload is None:
        warnings.append("Demo reviewer")
        reviewer = MockAIReviewer()
        payload = AIReviewPayload.model_validate_json(reviewer.generate_review_json(draft, chunks))
    valid_sources = list(chunks)
    if guide_raw_text:
        valid_sources.append(guide_raw_text)

    validated: list[ValidatedAISuggestion] = []
    for item in payload.suggestions:
        start = draft.find(item.sentence)
        if start == -1:
            continue
        if not any(item.rule_quote in src for src in valid_sources):
            continue

        validated.append(
            ValidatedAISuggestion(
                source="ai",
                issue_type=item.issue_type,
                start_offset=start,
                end_offset=start + len(item.sentence),
                original_text=item.sentence,
                rule_quote=item.rule_quote,
                explanation=item.explanation,
                suggested_fix=item.suggested_fix,
            )
        )

    return validated, warnings

