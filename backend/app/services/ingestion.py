import io
import json
import re
from typing import Literal, Optional

from google import genai
from google.genai import types
from pydantic import BaseModel, Field
from pypdf import PdfReader
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import BrandGuide, GuideChunk, Rule
from app.services.embeddings import EmbeddingProvider, get_embedding_provider


class ExtractedRuleItem(BaseModel):
    rule_type: Literal["banned_word", "product_name", "max_length", "style"]
    pattern: str = Field(..., min_length=1)
    replacement: Optional[str] = None
    original_quote: str = Field(..., min_length=1)
    severity: Literal["error", "warning"] = "warning"


class ExtractedRulesPayload(BaseModel):
    rules: list[ExtractedRuleItem] = Field(default_factory=list)


def extract_text_from_upload(filename: str, content: bytes) -> str:
    lower = filename.lower()
    if lower.endswith((".md", ".txt")):
        return content.decode("utf-8", errors="replace").strip()
    if lower.endswith(".pdf"):
        reader = PdfReader(io.BytesIO(content))
        pages = [page.extract_text() or "" for page in reader.pages]
        return "\n\n".join(pages).strip()
    raise ValueError(f"Unsupported file format for '{filename}'. Allowed: .md, .txt, .pdf")


def split_into_chunks(raw_text: str, max_chars: int = 1200) -> list[tuple[str, str]]:
    """Split guide text into (section, content) chunks by markdown headings."""
    lines = raw_text.splitlines()
    sections: list[tuple[str, list[str]]] = []
    current_section = "General"
    current_lines: list[str] = []

    heading_re = re.compile(r"^\s{0,3}#{1,3}\s+(.+?)\s*$")
    for line in lines:
        match = heading_re.match(line)
        if match:
            if current_lines and "\n".join(current_lines).strip():
                sections.append((current_section, current_lines))
            current_section = match.group(1).strip()
            current_lines = []
        else:
            current_lines.append(line)

    if current_lines and "\n".join(current_lines).strip():
        sections.append((current_section, current_lines))

    chunks: list[tuple[str, str]] = []
    for section, sec_lines in sections:
        text = "\n".join(sec_lines).strip()
        if len(text) <= max_chars:
            chunks.append((section, text))
            continue

        paragraphs = [p.strip() for p in re.split(r"\n\s*\n", text) if p.strip()]
        buffer = ""
        for para in paragraphs:
            if buffer and len(buffer) + len(para) + 2 > max_chars:
                chunks.append((section, buffer))
                buffer = para
            else:
                buffer = f"{buffer}\n\n{para}".strip() if buffer else para
        if buffer:
            chunks.append((section, buffer))

    return chunks


def extract_hard_rules_with_llm(raw_text: str) -> list[ExtractedRuleItem]:
    """Extract deterministic hard rules from a brand guide using Gemini structured output."""
    settings = get_settings()
    if not settings.gemini_api_key:
        return []

    client = genai.Client(api_key=settings.gemini_api_key)
    prompt = (
        "Extract deterministic brand compliance rules from the brand guide below.\n"
        "Only extract rules of type:\n"
        "- banned_word: words or phrases that must never be used (pattern = exact banned word/phrase)\n"
        "- product_name: exact product name casing/spelling (pattern = incorrect casing/spelling or product name; replacement = exact required spelling)\n"
        "- max_length: maximum character count limit (pattern = integer string like '280')\n"
        "- style: deterministic regex-checkable style rule if any\n"
        "For EVERY rule, `original_quote` MUST be an exact verbatim substring from the brand guide.\n"
        "Return valid JSON matching the schema.\n\n"
        f"BRAND GUIDE:\n{raw_text}"
    )

    response = client.models.generate_content(
        model=settings.llm_model,
        contents=prompt,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=ExtractedRulesPayload,
            temperature=0.0,
        ),
    )

    payload = ExtractedRulesPayload.model_validate(json.loads(response.text))
    # Validate that every original_quote truly appears in the guide text
    validated: list[ExtractedRuleItem] = []
    for item in payload.rules:
        if item.original_quote in raw_text:
            validated.append(item)
    return validated


def ingest_brand_guide(
    db: Session,
    client_id: str,
    filename: str,
    content: bytes,
    embedding_provider: EmbeddingProvider | None = None,
    extracted_rules: list[ExtractedRuleItem] | None = None,
) -> tuple[BrandGuide, int, int]:
    """Persist a brand guide, chunk & embed it, and store validated hard rules."""
    raw_text = extract_text_from_upload(filename, content)
    if not raw_text:
        raise ValueError("Uploaded brand guide is empty.")

    existing_count = db.query(BrandGuide).filter(BrandGuide.client_id == client_id).count()
    guide = BrandGuide(
        client_id=client_id,
        filename=filename,
        raw_text=raw_text,
        version=existing_count + 1,
        status="pending",
    )
    db.add(guide)
    db.flush()

    try:
        chunks = split_into_chunks(raw_text)
        provider = embedding_provider or get_embedding_provider()
        vectors = provider.embed_texts([c[1] for c in chunks])

        for (section, chunk_text), vector in zip(chunks, vectors):
            db.add(
                GuideChunk(
                    client_id=client_id,
                    guide_id=guide.id,
                    section=section,
                    content=chunk_text,
                    embedding=vector,
                )
            )

        rules_to_store = extracted_rules if extracted_rules is not None else extract_hard_rules_with_llm(raw_text)
        stored_rules = 0
        for item in rules_to_store:
            if item.original_quote not in raw_text:
                continue
            db.add(
                Rule(
                    client_id=client_id,
                    guide_id=guide.id,
                    rule_type=item.rule_type,
                    pattern=item.pattern,
                    replacement=item.replacement,
                    original_quote=item.original_quote,
                    severity=item.severity,
                )
            )
            stored_rules += 1

        guide.status = "indexed"
        db.commit()
        db.refresh(guide)
        return guide, len(chunks), stored_rules
    except Exception:
        guide.status = "failed"
        db.commit()
        raise
