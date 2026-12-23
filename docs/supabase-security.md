# Supabase authentication and deployment

VoiceGuard uses Supabase Auth access tokens. FastAPI verifies their signature, issuer, audience, expiry and authenticated role. Every private router establishes an owner context before accessing data. Cross-account client IDs return 404. The database migration adds RLS as defense in depth. The trusted PostgreSQL connection role may bypass RLS, so application ownership checks remain mandatory. Never expose its credentials to the browser.

## Configuration

Set these on the Railway backend service.

| Variable | Value |
| --- | --- |
| `SUPABASE_URL` | Project URL from Supabase Settings → API Keys |
| `SUPABASE_JWT_MODE` | `jwks` for asymmetric signing keys, or `hs256` for legacy shared-secret projects |
| `SUPABASE_JWT_SECRET` | Legacy JWT secret only when using `hs256` |
| `DATABASE_URL` | Supabase Connect → Session pooler URI, with password and `sslmode=require` |
| `FRONTEND_ORIGINS` | Comma-separated exact frontend origins, such as `https://voiceguard.up.railway.app` |
| `GEMINI_API_KEY` | Private Gemini API key |

On the frontend service set build variables `VITE_API_URL`, `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. Use the public anon or publishable key. Rebuild the frontend after changes. Never put the database password, service-role key or JWT secret in a `VITE_` variable.

Inspect Project Settings → JWT Keys to determine the active signing key. A standby key alone does not indicate the active signer. JWKS mode accepts ES256 and RS256 and caches public keys for `JWKS_CACHE_SECONDS` (default 300). Legacy mode accepts only HS256. After rotating keys, allow for cached keys and outstanding access tokens. Coordinate legacy secret rotation with API-key rotation and session expiry. Follow the [Supabase signing-key guide](https://supabase.com/docs/guides/auth/signing-keys).

Configure the site URL and allow `https://YOUR_FRONTEND/reset-password` in Authentication → URL Configuration. Configure email delivery and confirmation as needed. Authentication → Rate Limits controls sign-in and sign-up limits. Authentication → Attack Protection offers CAPTCHA settings. Enabling CAPTCHA also requires wiring the chosen provider's CAPTCHA token into the sign-up call. See the [CAPTCHA guide](https://supabase.com/docs/guides/auth/auth-captcha) and [rate limits guide](https://supabase.com/docs/guides/auth/rate-limits/change).

## Existing accounts

Back up the database first. Existing VoiceGuard accounts and Supabase Auth accounts have different IDs. Migration `0012_supabase_security` stops if any client or workspace setup owner is missing from `auth.users`. Establish and verify each user's Supabase identity, then explicitly map the old owner IDs to the corresponding Auth IDs in a controlled migration. The old foreign keys may need to be removed during that transaction. Review duplicate client names and workspace setup records before changing ownership. Do not infer ownership from unverified email addresses. The migration deliberately has no automatic downgrade.

Run `alembic upgrade head` against the backed-up target after reviewing the mapping. Local Docker's plain PostgreSQL instance lacks the Supabase `auth` schema. Use a Supabase development project or a Supabase local stack for migration testing.

## Limits

PostgreSQL stores one-second buckets with an advisory transaction lock per key. Cleanup runs hourly. Review defaults are 10/minute and 100/day, rewrite 5/minute and 50/day, upload 5/hour, retrieval 20/minute, other authenticated requests 120/minute and unauthenticated requests 30/minute per IP. Environment variables are listed in `.env.example`. Store failures allow requests and log a warning; authentication still applies. Monitor warnings and database health. The Gemini cap is process-local and resets on restart, so multiple replicas multiply the effective quota. Configure a conservative cap for the actual project quota.

Configure Uvicorn's trusted proxy addresses using `FORWARDED_ALLOW_IPS` for your deployment. Only trust known proxy addresses. Arbitrary client-supplied forwarded headers must never determine the rate-limit identity.

Run `pytest` from `backend`. The PostgreSQL concurrency test requires a migrated disposable database named `vg_security_test_*` and `TEST_RATE_LIMIT_POSTGRES=1`. Run `npm run build` and `npm test` from `frontend` after installing dependencies. Verify two real Supabase accounts against a staging deployment before production rollout.
