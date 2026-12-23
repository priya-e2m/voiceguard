import json
from typing import Sequence

from app.services.ai_reviewer import AIReviewerProvider, run_ai_review


class MockAIProvider(AIReviewerProvider):
    def __init__(self, responses: list[str]) -> None:
        self._responses = responses
        self.calls = 0

    def generate_review_json(self, draft: str, guidelines: Sequence[str]) -> str:
        idx = min(self.calls, len(self._responses) - 1)
        self.calls += 1
        return self._responses[idx]


def test_fabricated_sentence_and_quote_are_dropped() -> None:
    draft = "Our cream gives instant overnight results."
    chunks = ["Never promise immediate results. Always keep a caring tone."]

    payload = {
        "suggestions": [
            {
                "sentence": "This sentence is not in the draft.",
                "rule_quote": "Never promise immediate results.",
                "issue_type": "unsupported_claim",
                "explanation": "Fabricated sentence.",
                "suggested_fix": "Fix.",
            },
            {
                "sentence": "Our cream gives instant overnight results.",
                "rule_quote": "Fabricated rule quote not in guide.",
                "issue_type": "unsupported_claim",
                "explanation": "Fabricated quote.",
                "suggested_fix": "Fix.",
            },
            {
                "sentence": "Our cream gives instant overnight results.",
                "rule_quote": "Never promise immediate results.",
                "issue_type": "immediate_result",
                "explanation": "Promises immediate results.",
                "suggested_fix": "Our cream supports your skin over time.",
            },
        ]
    }
    provider = MockAIProvider([json.dumps(payload)])
    results, warnings = run_ai_review(draft, chunks, guide_raw_text="", provider=provider)

    assert warnings == []
    assert len(results) == 1
    assert results[0].original_text == "Our cream gives instant overnight results."
    assert results[0].start_offset == 0
    assert results[0].end_offset == len(draft)


def test_invalid_json_retries_once_then_returns_empty_with_warning() -> None:
    draft = "Hello world."
    chunks = ["Be friendly."]
    provider = MockAIProvider(["not valid json {", "still not valid json }"])

    results, warnings = run_ai_review(draft, chunks, guide_raw_text="", provider=provider)

    assert provider.calls == 2
    assert results == []
    assert len(warnings) == 1
    assert warnings == ["Demo reviewer"]


def test_gemini_fallback_after_invalid_primary(monkeypatch):
    import json
    from app.services import ai_reviewer as module
    from app.config import get_settings
    settings = get_settings()
    calls = []
    def generate(self, draft, guidelines):
        calls.append(self.model)
        if self.model == settings.llm_model:
            return "{"
        return json.dumps({"suggestions": []})
    monkeypatch.setattr(module.GeminiAIReviewerProvider, "generate_review_json", generate)
    provider = module.GeminiAIReviewerProvider()
    result, warnings = module.run_ai_review("Hello", ["Be friendly"], "", provider)
    assert calls == [settings.llm_model, settings.llm_model, settings.llm_model_fallback]
    assert result == [] and warnings == []
