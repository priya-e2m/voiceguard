from typing import Sequence
from sqlalchemy.orm import Session

from app.models import BrandGuide, Review, Rule, Suggestion
from app.services.ai_reviewer import (
    AIReviewerProvider,
    ValidatedAISuggestion,
    run_ai_review,
)
from app.services.embeddings import EmbeddingProvider, get_embedding_provider
from app.services.hard_rules import HardRuleViolation, check_hard_rules
from app.services.retrieval import retrieve_client_chunks


def _overlaps(a_start: int, a_end: int, b_start: int, b_end: int) -> bool:
    return a_start < b_end and b_start < a_end


def merge_and_dedupe_suggestions(
    code_violations: Sequence[HardRuleViolation],
    ai_suggestions: Sequence[ValidatedAISuggestion],
) -> list[dict]:
    """Merge code + AI suggestions, prefer code on overlapping offsets, sort by start_offset."""
    merged: list[dict] = []

    for v in code_violations:
        merged.append(
            {
                "rule_id": v.rule_id,
                "source": "code",
                "issue_type": v.issue_type,
                "start_offset": v.start_offset,
                "end_offset": v.end_offset,
                "original_text": v.original_text,
                "rule_quote": v.rule_quote,
                "explanation": v.explanation,
                "suggested_fix": v.suggested_fix,
            }
        )

    for ai in ai_suggestions:
        has_overlap = any(
            _overlaps(ai.start_offset, ai.end_offset, existing["start_offset"], existing["end_offset"])
            for existing in merged
        )
        if has_overlap:
            continue
        merged.append(
            {
                "rule_id": None,
                "source": "ai",
                "issue_type": ai.issue_type,
                "start_offset": ai.start_offset,
                "end_offset": ai.end_offset,
                "original_text": ai.original_text,
                "rule_quote": ai.rule_quote,
                "explanation": ai.explanation,
                "suggested_fix": ai.suggested_fix,
            }
        )

    merged.sort(key=lambda item: (item["start_offset"], item["end_offset"]))
    return merged


def create_review(
    db: Session,
    client_id: str,
    draft: str,
    embedding_provider: EmbeddingProvider | None = None,
    ai_provider: AIReviewerProvider | None = None,
) -> tuple[Review, list[str]]:
    """Run hard rules + RAG AI review, merge/dedupe, and persist Review + Suggestions."""
    rules = db.query(Rule).filter(Rule.client_id == client_id).all()
    code_violations = check_hard_rules(draft, rules)

    latest_guide = (
        db.query(BrandGuide)
        .filter(BrandGuide.client_id == client_id, BrandGuide.status == "indexed")
        .order_by(BrandGuide.created_at.desc())
        .first()
    )
    guide_raw_text = latest_guide.raw_text if latest_guide else ""

    warnings: list[str] = []
    ai_suggestions: list[ValidatedAISuggestion] = []

    embedder = embedding_provider or get_embedding_provider()
    query_vector = embedder.embed_query(draft)
    chunks = retrieve_client_chunks(db, client_id=client_id, query_embedding=query_vector, limit=5)

    if chunks:
        ai_suggestions, warnings = run_ai_review(
            draft=draft,
            chunks=[c.content for c in chunks],
            guide_raw_text=guide_raw_text,
            provider=ai_provider,
        )

    merged = merge_and_dedupe_suggestions(code_violations, ai_suggestions)

    review = Review(
        client_id=client_id,
        original_draft=draft,
        status="pending",
    )
    db.add(review)
    db.flush()

    for item in merged:
        db.add(
            Suggestion(
                review_id=review.id,
                rule_id=item["rule_id"],
                source=item["source"],
                issue_type=item["issue_type"],
                start_offset=item["start_offset"],
                end_offset=item["end_offset"],
                original_text=item["original_text"],
                rule_quote=item["rule_quote"],
                explanation=item["explanation"],
                suggested_fix=item["suggested_fix"],
                status="pending",
            )
        )

    db.commit()
    db.refresh(review)
    return review, warnings
