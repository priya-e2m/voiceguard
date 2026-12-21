import json
from pathlib import Path

from app.database import SessionLocal
from app.models import BrandGuide, Client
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
        print("Seed completed successfully.")
    finally:
        db.close()


if __name__ == "__main__":
    run_seed()
