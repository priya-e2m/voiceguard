# VoiceGuard performance investigation

## Before: evidence available

The supplied `supabase_logs.csv` contains 100 rows. **92 rows (92%)** report `relation "rate_limits" does not exist`; the remaining rows are Supabase Auth/API events and database checkpoint messages. It does not contain VoiceGuard HTTP timings, response sizes, SQL plans, or query duration fields, so endpoint latency, p95, row counts, scan type, and cold versus warm timings cannot be calculated from this export.

| Area | Measured evidence | Finding |
| --- | --- | --- |
| Rate limiter | 92 missing-table errors in 100 exported rows | The table expected by `PostgresRateLimitStore` was absent at the time of the export. The limiter ran before routine requests, adding a failing DB operation to them. |
| JWT/JWKS | One successful JWKS GET appears in the export | This is consistent with a cached key in that sample; the export does not include request-to-request JWT timings. |
| Review history | No VoiceGuard API request records in the export | Existing `GET /reviews` returned every review, both full draft text fields and all suggestion rows, with no pagination. |
| Draft list | Source inspection | Before the change, `GET /clients/{id}/drafts` loaded a page, then ran version count, review count, and latest-score queries for each row (up to 61 queries for 20 drafts). |
| Workspace summary | Source inspection | It loads drafts and reviews, then resolves suggestions through relationships in Python; this can create N+1 queries as the workspace grows. |
| Deployment region / connection type | Not present in CSV | Not reported as measured. Verify Railway service region and Supabase project region in their dashboards; inspect the host and port of `DATABASE_URL` without sharing credentials. |
| EXPLAIN, payload bytes, browser waterfall, cold path, table counts | Not present in CSV | Not measurable from the supplied file. |

## Changes made

- Added request timing logs with method, path, status, total milliseconds, SQL query count, and SQL execution milliseconds. Every 20 requests the backend logs the slowest 20 from its bounded in-memory sample.
- `/health` is now a DB-free liveness check. `/health/db` runs `SELECT 1` and returns its measured database time.
- Authenticated GET requests no longer use the write-based Postgres rate limiter. Ownership checks still run. The shared limiter remains on mutations and expensive actions.
- Increased the default in-process JWKS cache TTL from 5 to 10 minutes.
- Configured one SQLAlchemy pool per process with adjustable pool size/overflow/recycle, `pool_pre_ping`, a 5-second connect timeout, and a 15-second statement timeout.
- Moved Gemini startup self-check work to a background thread so it does not hold up API startup.
- Added Alembic migration `0013_query_performance` for commonly filtered/sorted indexes, safe creation of the missing limiter table, and statement-cached `auth.uid()` calls in RLS policies.
- Replaced `/data-revision`'s 12 separate whole-row hash queries with one statement that fingerprints only lightweight identity/status/update columns. The frontend now serializes revision polling, checks every 30 seconds, and does not trigger a full client-list fetch during the initial cache-cleanup check.
- Changed the clients list to return guide status, rule/chunk counts and review summaries from a fixed set of batched queries. The frontend no longer makes three extra requests per client while loading the list.

## After: measurements still required

| Endpoint / measure | Before | After |
| --- | --- | --- |
| `GET /reviews` latency, rows and payload | No request timing in export; unbounded full-text response in source | Capture from `request_timing` logs and browser Network panel. Response shape has not yet been made lightweight/paginated. |
| `GET /clients` | No timing or EXPLAIN evidence | Capture after deploying migration and exercising the route. |
| Draft list query count | Up to 61 by source inspection for 20 returned drafts | Now uses bulk version/review/score aggregates; expected fixed query count (including ownership and page select), to confirm in production request logs. |
| Workspace/activity | No timing or EXPLAIN evidence | Capture after deploying migration and exercising the routes. |
| Cold/warm requests, p95, first paint, payload bytes | Not available | Not verified. |
| Index scans and row counts | No database access/explain output in supplied logs | Run `EXPLAIN (ANALYZE, BUFFERS)` against a non-production or approved database after migrations. |

No production migration was run as part of this investigation. The Supabase dashboard was open, but a SQL query was not executed; production schema state therefore remains unconfirmed. The exported logs show the limiter table was missing at the log time. Run `alembic upgrade head` as a controlled pre-deploy migration, then verify `alembic_version`, `rate_limits`, RLS and query plans before claiming production improvements.

## Remaining work to verify the targets

1. Deploy the backend and migration, then capture `/health` and `/health/db` timings plus a normal authenticated session's request logs.
2. Add server-side pagination and lightweight list/detail responses for review history; remove per-row draft-list queries and workspace N+1 loading.
3. Capture `EXPLAIN (ANALYZE, BUFFERS)`, response sizes and browser request waterfalls for dashboard, workspace, editor and history.
4. Record Railway and Supabase regions and whether `DATABASE_URL` uses direct/session/transaction pooling.
5. Add test-database migration and query-plan checks to CI after the test DB provisioning path is available.

The 300 ms warm-list and 1.5 s history first-data targets are not yet demonstrated.
