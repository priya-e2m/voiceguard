from abc import ABC, abstractmethod
from dataclasses import dataclass
import json
from typing import Sequence

from google import genai
from google.genai import types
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
        response = self._client.models.generate_content(
            model=self.model,
            contents=user_prompt,
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                response_schema=AIReviewPayload,
                temperature=0.0,
            ),
        )
        return response.text or "{}"


def get_ai_reviewer_provider() -> AIReviewerProvider:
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
    last_error: str | None = None
    for attempt in range(2):
        try:
            raw_json = reviewer.generate_review_json(draft=draft, guidelines=chunks)
            data = json.loads(raw_json)
            payload = AIReviewPayload.model_validate(data)
            break
        except (json.JSONDecodeError, ValidationError, TypeError, ValueError) as exc:
            last_error = str(exc)
            continue

    if payload is None:
        warnings.append(f"AI reviewer returned invalid JSON after retry: {last_error}")
        return [], warnings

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
