from datetime import datetime, timedelta, timezone
import json
from pathlib import Path

from app.database import SessionLocal
from app.models import ActivityEvent, BrandGuide, Client, Draft, DraftVersion, Review, Rule, Suggestion
from app.services.embeddings import EmbeddingProvider, get_embedding_provider
from app.services.ingestion import ExtractedRuleItem, ingest_brand_guide

SEED_DIR = Path(__file__).resolve().parent

CLIENTS_DATA = [
    {
        "name": "GlowNest",
        "industry": "Skincare",
        "brand_voice": "Friendly, caring, reassuring. Never promise immediate results or use aggressive sales language.",
        "guide_file": "glownest.md",
        "fallback_rules": [
            ExtractedRuleItem(
                rule_type="product_name",
                pattern="GlowNest",
                replacement="GlowNest",
                original_quote='Always write "GlowNest" with a capital G and capital N.',
                severity="error",
            ),
            ExtractedRuleItem(
                rule_type="banned_word",
                pattern="miracle",
                replacement="effective",
                original_quote='Banned words: Never use "miracle" or "guaranteed" in any GlowNest copy, headline, or social caption.',
                severity="error",
            ),
            ExtractedRuleItem(
                rule_type="banned_word",
                pattern="guaranteed",
                replacement="proven",
                original_quote='Banned words: Never use "miracle" or "guaranteed" in any GlowNest copy, headline, or social caption.',
                severity="error",
            ),
        ],
    },
    {
        "name": "FinEdge",
        "industry": "Finance",
        "brand_voice": "Professional, trustworthy, transparent. No hype, always note investments carry risk.",
        "guide_file": "finedge.md",
        "fallback_rules": [
            ExtractedRuleItem(
                rule_type="product_name",
                pattern="FinEdge",
                replacement="FinEdge",
                original_quote='Always write "FinEdge" with a capital F and capital E.',
                severity="error",
            ),
            ExtractedRuleItem(
                rule_type="banned_word",
                pattern="risk-free",
                replacement="lower-risk",
                original_quote='Banned words and phrases: Never use "risk-free" or "guaranteed returns" in any FinEdge communication.',
                severity="error",
            ),
            ExtractedRuleItem(
                rule_type="banned_word",
                pattern="guaranteed returns",
                replacement="potential returns",
                original_quote='Banned words and phrases: Never use "risk-free" or "guaranteed returns" in any FinEdge communication.',
                severity="error",
            ),
            ExtractedRuleItem(
                rule_type="max_length",
                pattern="280",
                replacement=None,
                original_quote="For social posts, keep copy concise: max 280 characters for social posts.",
                severity="warning",
            ),
        ],
    },
    {
        "name": "RebelFit",
        "industry": "Fitness",
        "brand_voice": "Bold, energetic, motivational. Short punchy sentences, no passive voice, no shaming language.",
        "guide_file": "rebelfit.md",
        "fallback_rules": [
            ExtractedRuleItem(
                rule_type="product_name",
                pattern="RebelFit",
                replacement="RebelFit",
                original_quote='Always write "RebelFit" with a capital R and capital F.',
                severity="error",
            ),
            ExtractedRuleItem(
                rule_type="banned_word",
                pattern="easy",
                replacement="achievable",
                original_quote='Banned words: Never use "easy" or "effortless" to describe workouts, nutrition, or progress.',
                severity="error",
            ),
            ExtractedRuleItem(
                rule_type="banned_word",
                pattern="effortless",
                replacement="rewarding",
                original_quote='Banned words: Never use "easy" or "effortless" to describe workouts, nutrition, or progress.',
                severity="error",
            ),
        ],
    },
]


class _ZeroFallbackEmbedder(EmbeddingProvider):
    """Used only if GEMINI_API_KEY is unset during local/CI seeding."""

    def embed_texts(self, texts):
        return [[0.0] * 768 for _ in texts]


def _seed_client_workspace(db, client: Client) -> None:
    """Seed 2-3 drafts per client with multiple versions, reviews, and activity events."""
    now = datetime.now(timezone.utc)
    rules = db.query(Rule).filter(Rule.client_id == client.id).all()
    first_rule = rules[0] if rules else None

    sample_drafts_by_client = {
        "GlowNest": [
            {
                "title": "Spring Serum Launch Email",
                "writer_name": "Maya Lin",
                "status": "in_review",
                "latest_score": 85,
                "versions": [
                    ("created", "Initial draft created", "Glownest is here with a miracle serum!"),
                    ("manual_edit", "Expanded body copy", "GlowNest is here with a miracle serum for your daily routine."),
                    ("accepted_suggestion", "Replaced banned word", "GlowNest is here with an effective serum for your daily routine."),
                ],
            },
            {
                "title": "Evening Routine Social Post",
                "writer_name": "Alex Rivera",
                "status": "finalized",
                "latest_score": 100,
                "versions": [
                    ("created", "Initial draft created", "Wind down with GlowNest gentle cleanser."),
                    ("manual_edit", "Polished closing CTA", "Wind down with GlowNest gentle cleanser. Your skin deserves calm care."),
                ],
            },
        ],
        "FinEdge": [
            {
                "title": "Q2 Portfolio Update",
                "writer_name": "Jordan Patel",
                "status": "in_review",
                "latest_score": 90,
                "versions": [
                    ("created", "Initial draft created", "FinEdge offers risk-free growth for every investor."),
                    ("accepted_suggestion", "Softened risk claim", "FinEdge offers lower-risk growth options; all investments carry risk."),
                ],
            },
            {
                "title": "Retirement Planning Guide",
                "writer_name": "Jordan Patel",
                "status": "draft",
                "latest_score": 95,
                "versions": [
                    ("created", "Initial draft created", "Plan ahead with FinEdge transparent fee tools."),
                    ("manual_edit", "Added risk disclosure", "Plan ahead with FinEdge transparent fee tools. Investing involves risk."),
                ],
            },
        ],
        "RebelFit": [
            {
                "title": "30-Day Strength Challenge",
                "writer_name": "Samira Khan",
                "status": "in_review",
                "latest_score": 85,
                "versions": [
                    ("created", "Initial draft created", "RebelFit makes getting strong easy and effortless."),
                    ("accepted_suggestion", "Updated workout framing", "RebelFit makes getting strong achievable and rewarding."),
                ],
            },
            {
                "title": "Morning Mobility Reel Script",
                "writer_name": "Samira Khan",
                "status": "finalized",
                "latest_score": 100,
                "versions": [
                    ("created", "Initial draft created", "Show up for 10 minutes with RebelFit."),
                    ("manual_edit", "Added punchy closer", "Show up for 10 minutes with RebelFit. Move with purpose."),
                ],
            },
        ],
    }

    drafts_spec = sample_drafts_by_client.get(client.name, [])
    for idx, spec in enumerate(drafts_spec):
        versions_spec = spec["versions"]
        draft = Draft(
            client_id=client.id,
            title=spec["title"],
            current_text=versions_spec[-1][2],
            status=spec["status"],
            writer_name=spec["writer_name"],
            latest_score=spec["latest_score"],
            created_at=now - timedelta(days=2 - idx),
            updated_at=now - timedelta(hours=idx + 1),
        )
        db.add(draft)
        db.flush()

        for v_num, (change_type, summary, text) in enumerate(versions_spec, start=1):
            db.add(
                DraftVersion(
                    draft_id=draft.id,
                    client_id=client.id,
                    version_number=v_num,
                    text=text,
                    change_type=change_type,
                    summary=summary,
                    created_at=now - timedelta(days=2 - idx, hours=len(versions_spec) - v_num),
                )
            )

        review = Review(
            client_id=client.id,
            original_draft=versions_spec[0][2],
            final_draft=versions_spec[-1][2] if spec["status"] == "finalized" else None,
            status="finalized" if spec["status"] == "finalized" else "pending",
            created_at=now - timedelta(hours=idx + 2),
        )
        db.add(review)
        db.flush()

        if first_rule is not None:
            db.add(
                Suggestion(
                    review_id=review.id,
                    rule_id=first_rule.id,
                    source="code",
                    issue_type=first_rule.rule_type,
                    start_offset=0,
                    end_offset=min(8, len(versions_spec[0][2])),
                    original_text=versions_spec[0][2][:8],
                    rule_quote=first_rule.original_quote,
                    explanation=f"Check {first_rule.rule_type} compliance.",
                    suggested_fix=first_rule.replacement or first_rule.pattern,
                    status="accepted",
                )
            )

        db.add(
            ActivityEvent(
                client_id=client.id,
                draft_id=draft.id,
                event_type="draft_created",
                event_metadata={"title": draft.title, "writer_name": draft.writer_name},
                created_at=now - timedelta(days=2 - idx),
            )
        )
        db.add(
            ActivityEvent(
                client_id=client.id,
                draft_id=draft.id,
                event_type="review_run",
                event_metadata={"review_id": review.id, "score": spec["latest_score"]},
                created_at=now - timedelta(hours=idx + 2),
            )
        )

    db.commit()


def run_seed() -> None:
    db = SessionLocal()
    try:
        try:
            embedder: EmbeddingProvider = get_embedding_provider()
            # Probe whether API key is configured
            from app.config import get_settings

            if not get_settings().gemini_api_key:
                embedder = _ZeroFallbackEmbedder()
        except Exception:
            embedder = _ZeroFallbackEmbedder()

        for entry in CLIENTS_DATA:
            client = db.query(Client).filter(Client.name == entry["name"]).first()
            if not client:
                client = Client(
                    name=entry["name"],
                    industry=entry["industry"],
                    brand_voice=entry["brand_voice"],
                )
                db.add(client)
                db.commit()
                db.refresh(client)

            existing_guide = (
                db.query(BrandGuide)
                .filter(BrandGuide.client_id == client.id, BrandGuide.status == "indexed")
                .first()
            )
            if not existing_guide:
                guide_path = SEED_DIR / "brand_guides" / entry["guide_file"]
                content = guide_path.read_bytes()
                ingest_brand_guide(
                    db=db,
                    client_id=client.id,
                    filename=entry["guide_file"],
                    content=content,
                    embedding_provider=embedder,
                    extracted_rules=entry["fallback_rules"],
                )

            existing_draft = db.query(Draft).filter(Draft.client_id == client.id).first()
            if not existing_draft:
                _seed_client_workspace(db, client)

        print("Seed completed successfully.")
    finally:
        db.close()


if __name__ == "__main__":
    run_seed()
