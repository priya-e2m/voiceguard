# VoiceGuard

VoiceGuard reviews drafts against client brand guides. The FastAPI backend stores account-owned workspaces in PostgreSQL with pgvector. Redis caches review and rule results.

## Run locally

1. Copy `.env.example` to `.env`. Set `GEMINI_API_KEY` and a long random `AUTH_SECRET`. Keep both server-side.
2. Run `docker compose up --build`.
3. Open http://localhost:5173 and register. API docs are at http://localhost:8000/docs.

New accounts start empty. Settings manages clients and their archives. Open the profile menu → Account to change your password or export and import workspace data. Demo setup for empty workspaces uses the ingestion and review pipeline and requires Gemini access.

## Password recovery email

Local Docker runs Mailpit. Request a reset from the login page and open http://localhost:8025 to read the email and follow its link. Mailpit captures messages locally. It does not deliver them to external inboxes.

For real email delivery, set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_FROM`, `SMTP_STARTTLS=true`, and `PUBLIC_APP_URL` to your public HTTPS frontend URL. Keep SMTP credentials private and keep the Mailpit inbox inaccessible to the public. Reset links expire after 30 minutes and can be used once.

## Authentication and storage

The active Docker application uses HTTP authentication with Argon2 passwords, short-lived JWT access tokens, and an HttpOnly SameSite refresh cookie. Set `COOKIE_SECURE=true` behind HTTPS in production. Use a persistent, private `AUTH_SECRET` on every backend instance. Logging out revokes that session. Password changes revoke existing sessions.

Client data is scoped to the account. Deletion cascades through PostgreSQL and clears associated Redis caches. In-flight ingestion and reviews are cancelled at processing checkpoints. An external provider request already in progress must return before deletion completes.

Existing pre-account clients are retained with no owner by the migration and are inaccessible to registered users. Assign them deliberately through an administrative database operation if they should belong to an account. Back up the database before assigning ownership.

A browser-only AuthProvider prototype is included for local accounts. It uses IndexedDB and PBKDF2 and is not a security boundary. A complete browser-only workspace data adapter is not implemented, so use the HTTP provider with this application.

## Configuration

The backend reads `DATABASE_URL`, `REDIS_URL`, `GEMINI_API_KEY`, `LLM_MODEL`, `LLM_MODEL_FALLBACK`, `EMBEDDING_MODEL`, `EMBEDDING_DIM`, `AUTH_SECRET`, `COOKIE_SECURE`, and `CORS_ORIGINS`. `VITE_API_URL` sets the frontend API address. Check backend startup logs for Gemini model availability.

## Verification

Run `npm --prefix frontend run build`, `npm --prefix frontend test`, and `docker compose exec -T backend python -m pytest -q`.

The PostgreSQL isolation tests run only when `DATABASE_URL` names a disposable database starting with `vg_auth_verify_`. Run Alembic migrations against that database first. These tests use deterministic embedding and review providers.

## Deployment

### Supabase and Railway

Set `DATABASE_URL` in your ignored local `.env` or in Railway's backend Variables. Use the connection string from Supabase **Connect → Session pooler** if your network lacks IPv6. Percent-encode special characters in the password. Never commit the actual URL.

From the backend directory, run `python -m scripts.check_database` after installing `requirements.txt`. With Docker, run `docker compose run --rm --no-deps backend python -m scripts.check_database`. The check uses a read-only transaction and does not print credentials or modify the schema.

For Railway, run the same check in the backend environment, then run `alembic upgrade head` as a deployment migration after reviewing the target database and backing it up. The application requires pgvector. Set a persistent `AUTH_SECRET`, `COOKIE_SECURE=true`, your HTTPS `PUBLIC_APP_URL`, and matching `CORS_ORIGINS`. Configure external SMTP for recovery emails.

Run `alembic upgrade head` against PostgreSQL with pgvector before starting the backend. Serve the frontend with SPA route fallback and configure its API URL and allowed CORS origin. Use HTTPS and secure cookies.
