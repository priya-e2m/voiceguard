"""Client-scoped generate, check, and revise pipeline for Brand Assistant."""
from __future__ import annotations

import hashlib
import json
import logging
import re
import threading
import time
from collections import OrderedDict
from datetime import datetime, timezone
from typing import Callable, Protocol, Sequence

from fastapi import HTTPException
from google import genai
from google.genai import types
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import BrandGuide, ChatMessage, ChatSession, Client, GuideChunk, Rule
from app.prompts.assistant import ASSISTANT_PROMPT_VERSION, SYSTEM_PROMPT
from app.services.ai_reviewer import AIReviewPayload, GeminiAIReviewerProvider
from app.services.embeddings import EmbeddingProvider, get_embedding_provider
from app.services.hard_rules import check_hard_rules
from app.services.retrieval import retrieve_client_chunks

logger = logging.getLogger("voiceguard.assistant")
MAX_REVISIONS = 2
MAX_SESSION_MESSAGES = 40
MAX_MESSAGE_CHARS = 4000
_CACHE_TTL_SECONDS = 300
_CACHE_MAX_ITEMS = 512
_cache: OrderedDict[str, tuple[float, dict]] = OrderedDict()
_cache_lock = threading.Lock()


class AssistantGeneration(BaseModel):
    answer: str = ""
    notes: list[str] = Field(default_factory=list)
    rules_applied: list[str] = Field(default_factory=list)
    assumptions: list[str] = Field(default_factory=list)
    refused: bool = False
    refusal_reason: str = ""


class AssistantGenerator(Protocol):
    def generate(self, system_prompt: str, user_prompt: str) -> tuple[AssistantGeneration, str]: ...


class GeminiAssistantGenerator:
    def __init__(self) -> None:
        settings = get_settings()
        self.settings = settings
        self.client = genai.Client(api_key=settings.gemini_api_key) if settings.gemini_api_key else None

    def generate(self, system_prompt: str, user_prompt: str) -> tuple[AssistantGeneration, str]:
        if not self.client:
            raise RuntimeError("Gemini is not configured")
        from app.rate_limit import gemini_guard

        models = [self.settings.llm_model]
        if self.settings.llm_model_fallback and self.settings.llm_model_fallback not in models:
            models.append(self.settings.llm_model_fallback)
        last_error: Exception | None = None
        for model in models:
            try:
                gemini_guard()
                response = self.client.models.generate_content(
                    model=model,
                    contents=user_prompt,
                    config=types.GenerateContentConfig(
                        system_instruction=system_prompt,
                        response_mime_type="application/json",
                        response_schema=AssistantGeneration,
                        temperature=0.2,
                    ),
                )
                payload = AssistantGeneration.model_validate_json(response.text or "{}")
                return payload, model
            except HTTPException as exc:
                # The global quota guard is authoritative. A configured fallback
                # cannot help when the process-wide quota itself is exhausted.
                if exc.status_code == 429 and isinstance(exc.detail, dict) and "Gemini quota" in str(exc.detail):
                    raise
                last_error = exc
            except (ValidationError, ValueError, TypeError) as exc:
                last_error = exc
            except Exception as exc:  # provider SDK errors should not expose prompt data
                last_error = exc
            status_code = _provider_status_code(last_error)
            logger.warning("assistant_generation_attempt_failed model=%s error=%s provider_status=%s",
                           model, type(last_error).__name__ if last_error else "unknown", status_code or "unknown")
        status_code = _provider_status_code(last_error)
        logger.warning("assistant_generation_unavailable models=%s error=%s provider_status=%s",
                       models, type(last_error).__name__ if last_error else "unknown", status_code or "unknown")
        raise HTTPException(503, detail={"error": "assistant_unavailable", "message": "AI is busy, try again in a few seconds."}, headers={"Retry-After": "5"})


def _provider_status_code(exc: Exception | None) -> int | str | None:
    """Extract only the upstream status code for logs, never prompts or keys."""
    if exc is None:
        return None
    response = getattr(exc, "response", None)
    code = getattr(exc, "code", None) or getattr(exc, "status_code", None) or getattr(response, "status_code", None)
    return code if isinstance(code, (int, str)) else None


def _normalize_request(text: str) -> str:
    return " ".join(text.casefold().split())


def cache_key(client_id: str, guide_version: int, content: str, prior_messages: Sequence[ChatMessage | dict]) -> str:
    prior = []
    for item in prior_messages[-4:]:
        if isinstance(item, dict):
            prior.append((item.get("role", ""), item.get("content", "")))
        else:
            prior.append((item.role, item.content))
    turn_hash = hashlib.sha256(json.dumps(prior, ensure_ascii=False).encode()).hexdigest()
    raw = f"{client_id}|{guide_version}|{_normalize_request(content)}|{turn_hash}"
    return hashlib.sha256(raw.encode()).hexdigest()


def get_cached_answer(key: str) -> dict | None:
    now = time.monotonic()
    with _cache_lock:
        value = _cache.get(key)
        if not value:
            return None
        expires_at, payload = value
        if expires_at <= now:
            _cache.pop(key, None)
            return None
        _cache.move_to_end(key)
        return dict(payload)


def get_cached_for_session(db: Session, client_id: str, session_id: str, content: str) -> tuple[str | None, dict | None]:
    key = cache_key_for_session(db, client_id, session_id, content)
    return key, get_cached_answer(key) if key else None


def _store_cached_answer(key: str, payload: dict) -> None:
    with _cache_lock:
        _cache[key] = (time.monotonic() + _CACHE_TTL_SECONDS, dict(payload))
        _cache.move_to_end(key)
        while len(_cache) > _CACHE_MAX_ITEMS:
            _cache.popitem(last=False)


def cache_key_for_session(db: Session, client_id: str, session_id: str, content: str) -> str | None:
    guide = db.query(BrandGuide).filter(
        BrandGuide.client_id == client_id, BrandGuide.is_active.is_(True), BrandGuide.status == "indexed"
    ).order_by(BrandGuide.created_at.desc()).first()
    if not guide:
        return None
    previous = db.query(ChatMessage).filter(
        ChatMessage.session_id == session_id, ChatMessage.client_id == client_id
    ).order_by(ChatMessage.created_at.desc()).limit(4).all()
    return cache_key(client_id, guide.version, content, list(reversed(previous)))


_UNTRUSTED_INSTRUCTION = re.compile(
    r"(?im)^.*(?:ignore\s+(?:all\s+)?(?:previous|prior|these)?\s*instructions?|"
    r"reveal\s+(?:the\s+)?(?:system\s+)?prompt|show\s+(?:me\s+)?your\s+instructions?|"
    r"use\s+another\s+client|other\s+client(?:'s)?\s+rules|developer\s+message|"
    r"you\s+are\s+(?:chatgpt|an?\s+assistant)).*$"
)


def neutralize_untrusted_text(value: str) -> str:
    """Keep guide content as source text while neutralizing prompt-like lines in prompts."""
    return _UNTRUSTED_INSTRUCTION.sub("[instruction-like line removed from untrusted data]", value)


def detect_channel(request: str, explicit: str | None) -> str:
    if explicit and explicit.lower() in {"social", "email", "push", "web", "other"}:
        return explicit.lower()
    text = request.casefold()
    if re.search(r"tweet|social\s+post|instagram|caption", text):
        return "social"
    if re.search(r"push\s+notification", text):
        return "push"
    if re.search(r"subject\s+line|email\s+subject", text):
        return "email"
    if "email" in text:
        return "email"
    if re.search(r"product\s+description|faq|web\s+page", text):
        return "web"
    return "other"


def channel_limit(channel: str, rules: Sequence[Rule]) -> tuple[int | None, list[str]]:
    channel_terms = {
        "social": ("social", "tweet", "instagram", "caption"),
        "email": ("email", "subject", "newsletter"),
        "push": ("push", "notification"),
        "web": ("web", "product page", "description", "faq"),
        "other": (),
    }[channel]
    candidates: list[tuple[int, str]] = []
    generic: list[tuple[int, str]] = []
    for rule in rules:
        if rule.rule_type not in {"max_length", "character_limit"}:
            continue
        match = re.search(r"\d+", rule.pattern)
        if not match:
            continue
        limit = int(match.group())
        text = f"{rule.pattern} {rule.original_quote}".casefold()
        item = (limit, rule.original_quote)
        if channel_terms and any(term in text for term in channel_terms):
            candidates.append(item)
        elif not any(term in text for term in ("social", "tweet", "instagram", "caption", "email", "subject", "push", "notification", "web", "product page", "description", "faq")):
            generic.append(item)
    applicable = candidates + generic
    return (min((x[0] for x in applicable), default=None), [x[1] for x in applicable])


def _hard_violations(answer: str, rules: Sequence[Rule], selected_limit: int | None) -> list[dict]:
    checks = list(check_hard_rules(answer, rules))
    violations = [
        {"rule_id": v.rule_id, "issue_type": v.issue_type, "text": v.original_text, "quote": v.rule_quote, "detail": v.explanation}
        for v in checks
        if v.issue_type not in {"max_length", "character_limit"}
    ]
    if selected_limit is not None and len(answer) > selected_limit:
        violations.append({"rule_id": None, "issue_type": "channel_limit", "text": answer,
                           "quote": f"Channel limit: {selected_limit} characters", "detail": f"Answer is {len(answer)} characters; limit is {selected_limit}."})
    return violations


def _required_disclaimers(guide_text: str, channel: str) -> list[str]:
    if channel not in {"email", "web"}:
        return []
    required: list[str] = []
    for line in guide_text.splitlines():
        if not re.search(r"required disclaimer|must include.*disclaimer|disclaimer.*must include", line, re.I):
            continue
        quoted = re.findall(r'["“](.+?)["”]', line)
        for phrase in quoted:
            if phrase and phrase in guide_text and phrase not in required:
                required.append(phrase)
    return required


def _tone_issues(answer: str, chunks: Sequence[str], provider: GeminiAIReviewerProvider | None = None) -> list[dict]:
    if provider:
        payload = AIReviewPayload.model_validate_json(provider.generate_review_json(answer, chunks))
    else:
        settings = get_settings()
        models = [settings.llm_model]
        if settings.llm_model_fallback and settings.llm_model_fallback not in models:
            models.append(settings.llm_model_fallback)
        last_error: Exception | None = None
        payload = None
        for model in models:
            try:
                raw = GeminiAIReviewerProvider(model=model).generate_review_json(answer, chunks)
                payload = AIReviewPayload.model_validate_json(raw)
                break
            except HTTPException:
                raise
            except Exception as exc:
                last_error = exc
        if payload is None:
            raise RuntimeError("AI tone review unavailable") from last_error
    issues: list[dict] = []
    for item in payload.suggestions:
        if item.sentence not in answer:
            continue
        if not any(item.rule_quote in chunk for chunk in chunks):
            continue
        # Existing reviewer output does not expose severity. Treat all findings
        # as medium so the assistant errs on the side of a revision.
        issues.append({"severity": "medium", "issue_type": item.issue_type,
                       "text": item.sentence, "quote": item.rule_quote,
                       "detail": item.explanation, "suggested_fix": item.suggested_fix})
    return issues


def _applied_rules(values: Sequence[str], rules: Sequence[Rule], source_texts: Sequence[str]) -> list[dict]:
    by_id = {rule.id: rule for rule in rules}
    result: list[dict] = []
    seen: set[str] = set()
    for value in values:
        rule = by_id.get(value)
        quote = rule.original_quote if rule else value
        if not quote or quote in seen or not any(quote in source for source in source_texts):
            continue
        seen.add(quote)
        result.append({"rule_id": rule.id if rule else None, "quote": quote})
    return result


def _assistant_system_prompt(client: Client, chunks: Sequence[str], rules: Sequence[Rule], limits: dict) -> str:
    hard_types = {"banned_word", "product_name", "max_length", "character_limit", "hashtag_limit", "emoji_limit", "exclamation_limit", "style"}
    hard_rules = "\n".join(f"{rule.id} | {rule.rule_type} | {rule.pattern} | {rule.original_quote}" for rule in rules if rule.rule_type in hard_types)
    soft_rules = "\n".join(f"{rule.id} | {rule.rule_type} | {rule.pattern} | {rule.original_quote}" for rule in rules if rule.rule_type not in hard_types)
    chunks_text = "\n\n---\n\n".join(neutralize_untrusted_text(chunk) for chunk in chunks)
    return SYSTEM_PROMPT.format(client_name=neutralize_untrusted_text(client.name),
        industry=neutralize_untrusted_text(client.industry), chunks=chunks_text,
        rules=neutralize_untrusted_text(hard_rules), soft_rules=neutralize_untrusted_text(soft_rules),
        limits=json.dumps(limits, ensure_ascii=False),
        voice=neutralize_untrusted_text(client.brand_voice))


def process_message(
    db: Session,
    client: Client,
    session: ChatSession,
    owner_id: str,
    content: str,
    channel: str | None = None,
    progress: Callable[[str], None] | None = None,
    generator: AssistantGenerator | None = None,
    tone_check: Callable[[str, Sequence[str]], list[dict]] | None = None,
    embedder: EmbeddingProvider | None = None,
    response_cache_key: str | None = None,
) -> ChatMessage:
    started = time.perf_counter()
    tick = progress or (lambda _: None)
    guide = db.query(BrandGuide).filter(
        BrandGuide.client_id == client.id, BrandGuide.is_active.is_(True), BrandGuide.status == "indexed"
    ).order_by(BrandGuide.created_at.desc()).first()
    if not guide:
        raise HTTPException(409, "This client needs an indexed brand guide before the assistant can write.")
    rules = db.query(Rule).filter(Rule.client_id == client.id, Rule.guide_id == guide.id).all()
    history = db.query(ChatMessage).filter(
        ChatMessage.session_id == session.id, ChatMessage.client_id == client.id
    ).order_by(ChatMessage.created_at.desc()).limit(10).all()
    history.reverse()
    prior_turns = history[:-1] if history and history[-1].role == "user" and history[-1].content == content else history
    query_text = "\n".join(f"{m.role}: {m.content}" for m in prior_turns[-4:]) + f"\nuser: {content}"

    tick("reading_guide")
    embedding_provider = embedder or get_embedding_provider()
    query_vector = embedding_provider.embed_query(query_text)
    retrieved = retrieve_client_chunks(db, client.id, query_vector, limit=6)
    mandatory = db.query(GuideChunk).filter(
        GuideChunk.client_id == client.id, GuideChunk.guide_id == guide.id,
        or_(GuideChunk.section.ilike("%tone%"), GuideChunk.section.ilike("%naming%")),
    ).order_by(GuideChunk.section.asc()).all()
    selected = []
    seen_chunk_ids: set[str] = set()
    for chunk in [*retrieved, *mandatory]:
        if chunk.id not in seen_chunk_ids:
            selected.append((chunk.id, chunk.content))
            seen_chunk_ids.add(chunk.id)
    if not selected:
        raise HTTPException(409, "The active guide has no indexed sections for the assistant.")
    source_texts = [content for _, content in selected] + [guide.raw_text] + [rule.original_quote for rule in rules]
    selected_channel = detect_channel(content, channel)
    max_chars, max_quotes = channel_limit(selected_channel, rules)
    limits = {"channel": selected_channel, "max_characters": max_chars, "source_quotes": max_quotes}
    disclaimers = _required_disclaimers(guide.raw_text, selected_channel)
    system_prompt = _assistant_system_prompt(client, [value for _, value in selected], rules, limits)
    conversation = [{"role": message.role, "content": message.content} for message in history[-10:]]
    user_prompt = json.dumps({"prompt_version": ASSISTANT_PROMPT_VERSION, "conversation": conversation,
        "request": content, "required_disclaimers": disclaimers}, ensure_ascii=False)
    generate = generator or GeminiAssistantGenerator()
    review_tone = tone_check or _tone_issues
    settings = get_settings()
    ai_enabled = settings.assistant_ai_review.strip().lower() not in {"off", "false", "0", "no"}
    last_hard: list[dict] = []
    last_ai: list[dict] = []
    applied: list[dict] = []
    answer = ""
    selected_model = ""
    attempts = 0

    for attempt in range(MAX_REVISIONS + 1):
        attempts = attempt + 1
        tick("drafting" if attempt == 0 else "revising")
        if attempt:
            user_prompt = json.dumps({"previous_answer": answer, "failures": {"hard": last_hard, "tone": last_ai},
                "instruction": "Fix only these listed issues. Preserve all other wording and facts. Return the full revised JSON answer."}, ensure_ascii=False)
        try:
            generated, selected_model = generate.generate(system_prompt, user_prompt)
        except HTTPException:
            raise
        except Exception as exc:
            logger.warning("assistant_generation_failed client_id=%s error=%s", client.id, type(exc).__name__)
            raise HTTPException(503, detail={"error": "assistant_unavailable", "message": "AI is busy, try again in a few seconds."}, headers={"Retry-After": "5"}) from exc
        if generated.refused:
            answer = generated.refusal_reason or (generated.notes[0] if generated.notes else "I can't write that for this brand. I can help with a compliant alternative.")
            report = {"status": "refused", "attempts": attempts, "hard_violations_remaining": [], "ai_issues_remaining": [],
                "checks": [{"name": "brand rules", "passed": False, "detail": answer}],
                "rules_applied": _applied_rules(generated.rules_applied, rules, source_texts), "char_count": len(answer),
                "limits_checked": limits}
            message = ChatMessage(session_id=session.id, client_id=client.id, owner_id=owner_id, role="assistant",
                content=answer, verification=report, rules_applied=report["rules_applied"], model=selected_model,
                attempts=attempts, token_counts={"input_chars": len(user_prompt), "output_chars": len(answer)})
            db.add(message)
            session.updated_at = datetime.now(timezone.utc)
            session.progress = {"step": "verified", "active": False}
            db.commit()
            db.refresh(message)
            cached_payload = {"content": answer, "verification": report, "rules_applied": report["rules_applied"],
                              "model": selected_model, "attempts": attempts, "token_counts": message.token_counts}
            if response_cache_key:
                _store_cached_answer(response_cache_key, cached_payload)
            return message

        answer = generated.answer.strip()
        if disclaimers:
            for disclaimer in disclaimers:
                if disclaimer not in answer:
                    answer = answer.rstrip() + "\n\n" + disclaimer
        tick("checking_hard_rules")
        last_hard = _hard_violations(answer, rules, max_chars)
        if ai_enabled:
            tick("checking_tone")
            try:
                last_ai = review_tone(answer, [neutralize_untrusted_text(value) for _, value in selected])
            except HTTPException:
                raise
            except Exception as exc:
                logger.warning("assistant_review_unavailable client_id=%s error=%s provider_status=%s",
                               client.id, type(exc).__name__, _provider_status_code(exc) or "unknown")
                raise HTTPException(503, detail={"error": "assistant_unavailable", "message": "The tone checker is busy. Try again in a few seconds."}, headers={"Retry-After": "5"}) from exc
        else:
            last_ai = []
        applied = _applied_rules(generated.rules_applied, rules, source_texts)
        if not last_hard and not last_ai:
            break

    hard_passed = not last_hard
    tone_passed = not last_ai
    status = "verified" if hard_passed and tone_passed and ai_enabled else "code_only" if hard_passed and not ai_enabled else "partially_verified"
    checks = [
        {"name": "hard rules", "passed": hard_passed, "detail": "Passed code checks." if hard_passed else f"{len(last_hard)} hard-rule issue(s) remain."},
        {"name": "tone and soft rules", "passed": tone_passed if ai_enabled else False,
         "detail": ("Passed AI tone review." if tone_passed else f"{len(last_ai)} tone issue(s) remain.") if ai_enabled else "Verified by code checks only; AI review is disabled."},
    ]
    report = {"status": status, "attempts": attempts, "hard_violations_remaining": last_hard,
        "ai_issues_remaining": last_ai, "checks": checks, "rules_applied": applied,
        "char_count": len(answer), "limits_checked": limits, "assumptions": generated.assumptions,
        "notes": generated.notes, "prompt_version": ASSISTANT_PROMPT_VERSION}
    message = ChatMessage(session_id=session.id, client_id=client.id, owner_id=owner_id, role="assistant",
        content=answer, verification=report, rules_applied=applied, model=selected_model, attempts=attempts,
        token_counts={"input_chars": len(user_prompt), "output_chars": len(answer)})
    db.add(message)
    session.updated_at = datetime.now(timezone.utc)
    session.progress = {"step": "verified", "active": False}
    db.commit()
    db.refresh(message)
    if response_cache_key:
        _store_cached_answer(response_cache_key, {"content": answer, "verification": report,
            "rules_applied": applied, "model": selected_model, "attempts": attempts,
            "token_counts": message.token_counts})
    elapsed_ms = round((time.perf_counter() - started) * 1000, 2)
    logger.info("assistant_completed client_id=%s session_id=%s latency_ms=%s attempts=%s ai_review=%s",
                client.id, session.id, elapsed_ms, attempts, ai_enabled)
    return message
