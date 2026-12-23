from types import SimpleNamespace
from typing import Sequence
from sqlalchemy.orm import Session
from fastapi import HTTPException

from app.config import get_settings
from app.models import BrandGuide, Review, Rule, Suggestion
from app.services.ai_reviewer import (
    AIReviewerProvider,
    ValidatedAISuggestion,
    run_ai_review,
)
from app.services.cache import (
    get_cached_review,
    get_cached_rules,
    set_cached_review,
    set_cached_rules,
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


from app.services.operations import operation, checkpoint, OperationCancelled

def create_review(db, client_id, draft, embedding_provider=None, ai_provider=None):
    with operation(client_id):
        return _create_review(db, client_id, draft, embedding_provider, ai_provider)

def _create_review(
    db: Session,
    client_id: str,
    draft: str,
    embedding_provider: EmbeddingProvider | None = None,
    ai_provider: AIReviewerProvider | None = None,
) -> tuple[Review, list[str], bool]:
    """Run hard rules + RAG AI review, merge/dedupe, and persist Review + Suggestions."""
    latest_guide = (
        db.query(BrandGuide)
        .filter(BrandGuide.client_id == client_id, BrandGuide.is_active == True, BrandGuide.status == "indexed")
        .order_by(BrandGuide.created_at.desc())
        .first()
    )
    guide_version = latest_guide.version if latest_guide else 0
    guide_raw_text = latest_guide.raw_text if latest_guide else ""

    settings = get_settings()
    compatible = latest_guide is not None and latest_guide.embedding_model == settings.embedding_model and latest_guide.embedding_dim == settings.embedding_dimension
    reindexed = False
    if latest_guide is not None and not compatible:
        from app.services.ingestion import ensure_guide_embeddings
        ensure_guide_embeddings(db, latest_guide, embedding_provider)
        compatible = True
        reindexed = True
    cached_payload = get_cached_review(client_id, guide_version, draft) if compatible and not reindexed else None
    if cached_payload is not None:
        review = Review(
            client_id=client_id,
            original_draft=draft,
            status="pending",
            warnings=cached_payload.get("warnings", []),
        )
        db.add(review)
        db.flush()
        for item in cached_payload.get("suggestions", []):
            db.add(
                Suggestion(
                    review_id=review.id,
                    rule_id=item.get("rule_id"),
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
        return review, cached_payload.get("warnings", []), True

    cached_rules = get_cached_rules(client_id, guide_version)
    if cached_rules is not None:
        rules = [SimpleNamespace(**r) for r in cached_rules]
    else:
        db_rules = db.query(Rule).filter(Rule.client_id == client_id,
            Rule.guide_id == latest_guide.id).all() if latest_guide else []
        rules = db_rules
        set_cached_rules(
            client_id,
            guide_version,
            [
                {
                    "id": r.id,
                    "client_id": r.client_id,
                    "guide_id": r.guide_id,
                    "rule_type": r.rule_type,
                    "pattern": r.pattern,
                    "replacement": r.replacement,
                    "original_quote": r.original_quote,
                    "severity": r.severity,
                }
                for r in db_rules
            ],
        )

    code_violations = check_hard_rules(draft, rules)

    warnings: list[str] = []
    ai_suggestions: list[ValidatedAISuggestion] = []

    try:
        if not compatible:
            raise ValueError("Guide embedding mismatch; re-index the active guide before review.")
        embedder = embedding_provider or get_embedding_provider()
        query_vector = embedder.embed_query(draft)
        chunks = retrieve_client_chunks(db, client_id=client_id, query_embedding=query_vector, limit=5)

        if chunks:
            ai_suggestions, ai_warnings = run_ai_review(
                draft=draft,
                chunks=[c.content for c in chunks],
                guide_raw_text=guide_raw_text,
                provider=ai_provider,
            )
            warnings.extend(ai_warnings)
    except OperationCancelled:
        raise
    except HTTPException:
        raise
    except Exception as exc:
        warnings.append("AI review unavailable")

    checkpoint()
    merged = merge_and_dedupe_suggestions(code_violations, ai_suggestions)

    review = Review(
        client_id=client_id,
        original_draft=draft,
        status="pending",
        warnings=warnings,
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

    set_cached_review(
        client_id,
        guide_version,
        draft,
        {"suggestions": merged, "warnings": warnings},
    )
    return review, warnings, False




