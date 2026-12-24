# Architecture & Design Decisions

## 1. Why `pgvector`?
Using PostgreSQL with `pgvector` keeps relational data (`clients`, `brand_guides`, `rules`, `reviews`, `suggestions`) and vector embeddings (`guide_chunks`) in a single transactional database. This avoids cross-service synchronization issues and lets us enforce strict tenant isolation in SQL.

## 2. Why Hard Rules Are in Code
Deterministic rules—banned words, exact product-name casing, and character limits—are checked in Python using `re` (`\b...\b`, `re.IGNORECASE`, `re.escape`) rather than an LLM. Code checks are 100% reproducible, zero-latency, zero-cost, and return exact character offsets (`match.start()`, `match.end()`).

## 3. How Client Isolation Works
Every `guide_chunks` row has a `client_id` foreign key and index. Retrieval always filters by `client_id` **in the SQL `WHERE` clause before similarity ordering**:
```sql
SELECT id, content
FROM guide_chunks
WHERE client_id = :client_id
ORDER BY embedding <=> CAST(:query_embedding AS vector)
LIMIT 5;
```
Rules and chunks from one client can never appear in another client's review.

## 4. How AI Output Is Validated
1. The LLM is constrained to structured JSON (`{"suggestions": [...]}`) via Pydantic (`AIReviewPayload`).
2. Invalid JSON triggers **one retry**; if it still fails, the AI reviewer returns an empty list with a warning while code-based hard-rule results are still returned.
3. Every AI suggestion is post-validated:
   - `sentence` must exist verbatim in the draft (so we can compute exact `start_offset` / `end_offset`; otherwise dropped).
   - `rule_quote` must exist verbatim in the selected client's guide text or retrieved chunks (otherwise dropped to prevent fabricated citations).
4. Code and AI suggestions are merged, overlapping offsets are deduplicated (preferring `code`), and results are sorted by `start_offset`.

## 5. Why Draft Versioning Is Append-Only (Storage & Limits)
- **Auditability & Safe Rollback**: `draft_versions` is append-only—restoring version `v` creates a new version (`version_number = max + 1`, `change_type = "restore"`) rather than mutating or deleting history. Writers can always inspect or revert to any prior state.
- **60-Second Autosave Collapsing**: Consecutive `manual_edit` updates within 60 seconds update the latest `manual_edit` version in-place instead of creating a new row, preventing unbounded row growth during active typing while preserving distinct milestones (`accepted_suggestion`, `rewrite_applied`, `restore`).
- **Storage & Limits**: Full text snapshots per version are stored in PostgreSQL `TEXT` columns (TOAST-compressed). Paginated list endpoints (`/drafts`, `/activity`) cap responses at 20 items per page, and drafts are soft-archived (`status = "archived"`) rather than hard-deleted so audit trails remain intact.

## 6. Why Redis Is Only an Optional Performance Layer
- **PostgreSQL as Source of Truth**: All durable state (`clients`, `brand_guides`, `rules`, `reviews`, `suggestions`, `draft_versions`) lives in PostgreSQL. Redis is strictly an optional performance layer for:
  - **Cache 1 (`rules:{client_id}:{guide_version}`, TTL 3600s)**: Avoids repeated `rules` table queries during reviews.
  - **Cache 2 (`review:{client_id}:{guide_version}:{sha256(draft)}`, TTL 86400s)**: Skips redundant embedding + Gemini LLM calls for identical `(client_id, guide_version, draft)` inputs, returning `cached: true`.
  - **Sliding-Window Rate Limiter**: Limits `POST /reviews` to 20 requests per 60s per IP using Redis sorted sets (`429` with `Retry-After`).
  - **Background Guide Ingestion**: Uses RQ when Redis is available, with automatic fallback to FastAPI `BackgroundTasks`.
- **Graceful Failure Fallback**: `app/services/cache.py` wraps all Redis operations in `try/except`, logs a warning, and returns `None`/`False` (or allows requests in the rate limiter) if `REDIS_URL` is unset or Redis is unreachable.
- **Cache Invalidation Strategy**: Uploading a new brand guide (`POST /clients/{id}/guides`) immediately invalidates `rules:{client_id}:*` and increments `guide_version` once indexed, naturally busting both rule and review cache keys without stale cross-version hits.

## 7. Brand Guide Ingestion Pipeline & Zero-Downtime Activation
- **7-Step Tracked Pipeline**: Every guide upload creates an `IngestionJob` with 7 `IngestionStep` rows (`uploaded`, `text_extracted`, `chunked`, `embedded`, `vectors_stored`, `rules_extracted`, `ready`). Each step records `status`, `metrics` (e.g. `chunks_count`, `vectors_count`, `rules_count`), `started_at`, `finished_at`, and `error`.
- **Zero-Downtime Version Activation**: Newly uploaded `BrandGuide` rows start with `is_active = False`. The previous active guide remains `is_active = True` until the `ready` step succeeds, ensuring failed or in-progress ingestions never break live reviews.
- **Step-Level Retry**: `POST /clients/{id}/guides/{guide_id}/ingestion/retry` supports retrying from a specific `from_step`, resetting downstream steps and cleaning up partial chunks/rules before re-running.

## 8. Known Limitations
- **Offset drift**: Character offsets are computed against `original_draft`. If the writer manually edits the draft after review without re-running `POST /reviews`, earlier offsets will no longer align.
- **LLM recall**: Soft-rule detection depends on the LLM and top-5 retrieved chunks; subtle tone violations may occasionally be missed.

## 9. Live workspace data

PostgreSQL is the sole workspace store. The frontend HTTP facade invalidates queries after mutations, broadcasts changes across tabs and polls a database revision for external changes. Client-scoped endpoints filter records by client ID. Workspace setup invokes the same ingestion and draft services as the API.
# Supabase JWT verification and rate limiting

FastAPI verifies access tokens locally against pinned signing algorithms. This keeps authorization independent of frontend state. RLS complements application ownership checks because a trusted backend database role can bypass policies. Return 404 for foreign clients to avoid exposing their existence.

PostgreSQL counters coordinate limits across replicas without requiring Redis. The store fails open on errors while authentication remains enforced. One-second buckets and clock leeway introduce small timing tolerances. The Gemini cap is process-local and must be adjusted for replica count and provider quotas. Consider Redis for higher throughput or a shared provider quota guard.
# Brand Assistant (2026-12)

- Assistant chats are stored in `chat_sessions` and `chat_messages`, scoped to both the owning user and client. Deleting a client or session cascades to its chat data. The migration enables and forces RLS with an owner policy; API routes also verify the owner and client on every session, message, feedback, and draft operation.
- Each answer uses the client's active indexed guide only. Retrieval first filters by client and guide, ranks the best six chunks, then adds Tone and Naming sections. All parsed rules are supplied to generation and hard-rule checks. The request embedding includes the current prompt and recent conversation; the previous two turns are present in the prompt context.
- Gemini returns schema-checked JSON at temperature 0.2. Code checks enforce parsed hard rules and channel character limits; optional AI review checks tone and soft rules. `ASSISTANT_AI_REVIEW=off` disables that second pass and labels output `code_only`. `on` enables it. If checks fail, the assistant may revise twice after the first generation, then returns the final answer with remaining issues in its verification report. It never returns an unchecked intermediate answer.
- Generation tries `LLM_MODEL` then `LLM_MODEL_FALLBACK` when a model call or structured response fails. A provider outage returns a retryable 503; the assistant does not silently substitute mock output. The shared process quota guard can return 429 and the endpoint preserves `Retry-After`.
- Assistant message input is capped at 4,000 characters and a chat at 40 messages. The API rate limits generation to `ASSISTANT_RATE_PER_MINUTE` per minute and `ASSISTANT_RATE_PER_DAY` per day, per authenticated user. A process-local response cache lasts five minutes and is bounded to 512 entries. Cache keys include client, guide version, normalized request, and recent turn context; cache hits do not consume the assistant request limiter. Cache entries are not shared across Railway replicas.
- Verification reports cite exact rule or guide quotes when available and list unresolved hard/tone checks. The current `token_counts` field records character counts (`input_chars`, `output_chars`), not provider-reported tokens; generation and review model usage may therefore be higher than those values imply.
- Worst-case calls can exceed five: three generation attempts plus up to three tone-review calls, and each stage may try the fallback model. This is the implementation of the requested initial generation plus two revisions with a separate AI tone check on each candidate. The shared Gemini guard remains the final quota control.
