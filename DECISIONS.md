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

## 6. Known Limitations
- **Offset drift**: Character offsets are computed against `original_draft`. If the writer manually edits the draft after review without re-running `POST /reviews`, earlier offsets will no longer align.
- **LLM recall**: Soft-rule detection depends on the LLM and top-5 retrieved chunks; subtle tone violations may occasionally be missed.
