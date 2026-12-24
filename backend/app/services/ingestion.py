import io
import json
import re
from datetime import datetime, timezone
from typing import Literal, Optional

from fastapi import HTTPException
from google import genai
from google.genai import types
from pydantic import BaseModel, Field
from pypdf import PdfReader
from sqlalchemy.orm import Session
from app.services.operations import checkpoint, OperationCancelled

from app.config import get_settings
from app.models import BrandGuide, GuideChunk, IngestionJob, IngestionStep, Rule
from app.services.embeddings import EmbeddingProvider, get_embedding_provider

INGESTION_STEPS: tuple[str, ...] = (
    "uploaded",
    "text_extracted",
    "chunked",
    "embedded",
    "vectors_stored",
    "rules_extracted",
    "ready",
)


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class ExtractedRuleItem(BaseModel):
    rule_type: Literal["banned_word", "product_name", "max_length", "style"]
    pattern: str = Field(..., min_length=1)
    replacement: Optional[str]
    original_quote: str = Field(..., min_length=1)
    severity: Literal["error", "warning"]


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

    import time
    response = None
    for model in dict.fromkeys([settings.llm_model, settings.llm_model_fallback]):
        if not model:
            continue
        try:
            from app.rate_limit import gemini_guard
            gemini_guard()
            response = client.models.generate_content(
                model=model, contents=prompt,
                config=types.GenerateContentConfig(response_mime_type="application/json",
                    response_schema=ExtractedRulesPayload, temperature=0.0))
            break
        except Exception as exc:
            if getattr(exc, "code", None) not in (429, 500, 502, 503, 504):
                raise
            last_error = exc
            time.sleep(2)
    if response is None:
        raise last_error

    payload = ExtractedRulesPayload.model_validate(json.loads(response.text))
    # Validate that every original_quote truly appears in the guide text
    validated: list[ExtractedRuleItem] = []
    for item in payload.rules:
        if item.original_quote in raw_text:
            validated.append(item)
    return validated


def create_ingestion_job(
    db: Session,
    guide: BrandGuide,
    file_size_bytes: int | None = None,
) -> IngestionJob:
    """Create an IngestionJob with all 7 steps, marking upload and text extraction done."""
    now = _utcnow()
    job = IngestionJob(
        client_id=guide.client_id,
        guide_id=guide.id,
        status="processing",
        overall_progress=28,
        started_at=now,
    )
    db.add(job)
    db.flush()

    for step_key in INGESTION_STEPS:
        if step_key == "uploaded":
            step = IngestionStep(
                job_id=job.id,
                step_key=step_key,
                status="done",
                metrics={"filename": guide.filename, "bytes": file_size_bytes or len(guide.raw_text.encode("utf-8"))},
                started_at=now,
                finished_at=now,
            )
        elif step_key == "text_extracted":
            step = IngestionStep(
                job_id=job.id,
                step_key=step_key,
                status="done",
                metrics={"char_count": len(guide.raw_text)},
                started_at=now,
                finished_at=now,
            )
        else:
            step = IngestionStep(
                job_id=job.id,
                step_key=step_key,
                status="waiting",
                metrics={},
            )
        db.add(step)

    db.flush()
    return job


def _update_progress(job: IngestionJob, steps_by_key: dict[str, IngestionStep]) -> None:
    done_count = sum(1 for s in steps_by_key.values() if s.status in ("done", "skipped"))
    job.overall_progress = int((done_count / len(INGESTION_STEPS)) * 100)


def run_ingestion_pipeline(
    db: Session,
    guide: BrandGuide,
    job: IngestionJob,
    embedding_provider: EmbeddingProvider | None = None,
    extracted_rules: list[ExtractedRuleItem] | None = None,
    from_step: str | None = None,
) -> tuple[int, int]:
    """Execute ingestion steps for a BrandGuide and track progress in IngestionJob/IngestionStep."""
    steps = db.query(IngestionStep).filter(IngestionStep.job_id == job.id).all()
    steps_by_key = {s.step_key: s for s in steps}

    start_idx = INGESTION_STEPS.index(from_step) if from_step in INGESTION_STEPS else 0
    if from_step:
        job.status = "processing"
        job.error = None
        job.finished_at = None
        for key in INGESTION_STEPS[start_idx:]:
            if key in steps_by_key:
                steps_by_key[key].status = "waiting"
                steps_by_key[key].error = None
                steps_by_key[key].started_at = None
                steps_by_key[key].finished_at = None
        if start_idx <= INGESTION_STEPS.index("vectors_stored"):
            db.query(GuideChunk).filter(GuideChunk.guide_id == guide.id).delete()
        if start_idx <= INGESTION_STEPS.index("rules_extracted"):
            db.query(Rule).filter(Rule.guide_id == guide.id).delete()
        db.flush()

    current_step: IngestionStep | None = None
    chunks: list[tuple[str, str]] = []
    vectors: list[list[float]] = []
    stored_rules = 0

    try:
        # 1. uploaded & 2. text_extracted (if re-running from earlier)
        for key in ("uploaded", "text_extracted"):
            step = steps_by_key.get(key)
            if step and step.status != "done":
                current_step = step
                step.status = "running"
                step.started_at = _utcnow()
                step.finished_at = _utcnow()
                step.status = "done"
                _update_progress(job, steps_by_key)
                db.commit()

        # 3. chunked
        chunk_step = steps_by_key["chunked"]
        if chunk_step.status != "done":
            current_step = chunk_step
            chunk_step.status = "running"
            chunk_step.started_at = _utcnow()
            chunks = split_into_chunks(guide.raw_text)
            chunk_step.metrics = {"chunks_count": len(chunks)}
            chunk_step.finished_at = _utcnow()
            chunk_step.status = "done"
            _update_progress(job, steps_by_key)
            db.commit()
        else:
            chunks = split_into_chunks(guide.raw_text)

        # 4. embedded
        embed_step = steps_by_key["embedded"]
        if embed_step.status != "done":
            current_step = embed_step
            embed_step.status = "running"
            embed_step.started_at = _utcnow()
            db.commit()
            provider = embedding_provider or get_embedding_provider()
            vectors = provider.embed_texts([c[1] for c in chunks])
            checkpoint()
            embed_step.metrics = {"vectors_count": len(vectors)}
            embed_step.finished_at = _utcnow()
            embed_step.status = "done"
            _update_progress(job, steps_by_key)
            db.commit()
        elif steps_by_key["vectors_stored"].status != "done":
            provider = embedding_provider or get_embedding_provider()
            vectors = provider.embed_texts([c[1] for c in chunks])
            checkpoint()

        # 5. vectors_stored
        store_step = steps_by_key["vectors_stored"]
        if store_step.status != "done":
            current_step = store_step
            store_step.status = "running"
            store_step.started_at = _utcnow()
            for (section, chunk_text), vector in zip(chunks, vectors):
                db.add(
                    GuideChunk(
                        client_id=guide.client_id,
                        guide_id=guide.id,
                        section=section,
                        content=chunk_text,
                        embedding=vector,
                        embedding_status="embedded",
                        token_count=max(1, len(chunk_text.split())),
                    )
                )
            db.flush()
            guide.embedding_model = getattr(provider, "model", None)
            guide.embedding_dim = len(vectors[0]) if vectors else None
            store_step.metrics = {"stored_chunks": len(chunks)}
            store_step.finished_at = _utcnow()
            store_step.status = "done"
            _update_progress(job, steps_by_key)
            db.commit()

        # 6. rules_extracted
        rules_step = steps_by_key["rules_extracted"]
        if rules_step.status != "done":
            current_step = rules_step
            rules_step.status = "running"
            rules_step.started_at = _utcnow()
            db.commit()
            rules_to_store = extracted_rules if extracted_rules is not None else extract_hard_rules_with_llm(guide.raw_text)
            checkpoint()
            for item in rules_to_store:
                if item.original_quote not in guide.raw_text:
                    continue
                db.add(
                    Rule(
                        client_id=guide.client_id,
                        guide_id=guide.id,
                        rule_type=item.rule_type,
                        pattern=item.pattern,
                        replacement=item.replacement,
                        original_quote=item.original_quote,
                        severity=item.severity,
                    )
                )
                stored_rules += 1
            db.flush()
            rules_step.metrics = {"rules_count": stored_rules}
            rules_step.finished_at = _utcnow()
            rules_step.status = "done"
            _update_progress(job, steps_by_key)
            db.commit()

        # 7. ready — only now deactivate previous active guide and activate this one
        ready_step = steps_by_key["ready"]
        current_step = ready_step
        ready_step.status = "running"
        ready_step.started_at = _utcnow()

        db.query(BrandGuide).filter(
            BrandGuide.client_id == guide.client_id,
            BrandGuide.id != guide.id,
            BrandGuide.is_active.is_(True),
        ).update({"is_active": False}, synchronize_session="fetch")

        guide.is_active = True
        guide.status = "indexed"
        ready_step.finished_at = _utcnow()
        ready_step.status = "done"
        job.status = "completed"
        job.overall_progress = 100
        job.finished_at = _utcnow()
        db.commit()
        db.refresh(guide)
        return len(chunks), stored_rules
    except OperationCancelled:
        db.rollback()
        raise
    except Exception as exc:
        now = _utcnow()
        if isinstance(exc, HTTPException):
            detail = exc.detail
            error_message = detail.get("message", detail.get("error", "Request rejected")) if isinstance(detail, dict) else str(detail)
        else:
            error_message = type(exc).__name__
        if current_step is not None:
            current_step.status = "failed"
            current_step.error = str(error_message)[:500]
            current_step.finished_at = now
        job.status = "failed"
        job.error = str(error_message)[:500]
        job.finished_at = now
        guide.status = "failed"
        db.commit()
        raise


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
        is_active=False,
    )
    db.add(guide)
    db.flush()

    job = create_ingestion_job(db, guide, file_size_bytes=len(content))
    chunks_count, rules_count = run_ingestion_pipeline(
        db,
        guide=guide,
        job=job,
        embedding_provider=embedding_provider,
        extracted_rules=extracted_rules,
    )
    return guide, chunks_count, rules_count



def ensure_guide_embeddings(db, guide, provider=None):
    """Replace vectors only after a complete successful embedding run."""
    settings = get_settings()
    if guide.embedding_model == settings.embedding_model and guide.embedding_dim == settings.embedding_dimension:
        return
    embedder = provider or get_embedding_provider()
    chunks = split_into_chunks(guide.raw_text)
    vectors = embedder.embed_texts([content for _, content in chunks])
    if not chunks or len(vectors) != len(chunks) or any(len(v) != settings.embedding_dimension for v in vectors):
        raise ValueError("Re-index returned invalid embeddings")
    db.query(GuideChunk).filter(GuideChunk.guide_id == guide.id).delete(synchronize_session=False)
    for (section, content), vector in zip(chunks, vectors):
        db.add(GuideChunk(client_id=guide.client_id, guide_id=guide.id, section=section,
            content=content, embedding=vector, embedding_status="embedded",
            token_count=max(1, len(content.split()))))
    guide.embedding_model = settings.embedding_model
    guide.embedding_dim = settings.embedding_dimension
    db.commit()
