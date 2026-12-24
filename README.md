# VoiceGuard

VoiceGuard helps writers review drafts against each client's brand guidelines. It combines deterministic rule checks with Gemini-assisted feedback, suggested edits, and a record of each review.

## What you can do

- Manage clients and upload brand guides for indexing.
- Review drafts for terminology, tone, claims, and explicit brand rules.
- Accept, dismiss, or edit suggestions and save the final draft.
- Browse draft versions, reviews, and client activity.
- Ask a per-client Brand Assistant to draft or refine content from the active brand guide, inspect its verification report, and use a final answer in a draft.
- Sign in with Supabase Auth to access your own workspace.

## Architecture

| Component | Technology |
| --- | --- |
| Frontend | React, TypeScript, Vite |
| API | FastAPI, SQLAlchemy, Alembic |
| Authentication | Supabase Auth, verified JWT access tokens |
| Storage | PostgreSQL with pgvector |
| AI | Gemini generation and embeddings |
| Deployment | Docker, Railway |

The API checks client ownership on private routes. The security migration adds PostgreSQL row-level security as an additional layer. See [Supabase security and migration](docs/supabase-security.md) for details.

## Local development

### Prerequisites

- Docker Desktop with Docker Compose
- A Supabase development project with Auth and pgvector
- A Gemini API key for live AI reviews and embeddings

### Setup

1. Copy `.env.example` to `.env` in the repository root.
2. Set `DATABASE_URL` to the development project's session-pooler connection URI from Supabase **Connect**. Include `sslmode=require` and percent-encode special characters in the password.
3. Set `SUPABASE_URL` and `SUPABASE_ANON_KEY` to the project URL and public anon or publishable key. Set `SUPABASE_JWT_MODE` to match the project's signing mode.
4. Set `GEMINI_API_KEY` and confirm `FRONTEND_ORIGINS=https://voiceguard.up.railway.app`.
5. Review the migrations and back up any existing database before starting the stack. Compose runs `alembic upgrade head` on backend startup.

```bash
docker compose up --build
```

Open [VoiceGuard](https://voiceguard.up.railway.app), or check [API health](https://voiceguard-production-5216b7cb.up.railway.app/health). Register or sign in using the configured Supabase project.

The bundled PostgreSQL container has no Supabase Auth schema. The current authentication migration requires a Supabase database or local Supabase stack. Keep test and production databases separate.

To stop the stack, run `docker compose down`. This preserves the named database volume.

## Configuration

Keep `.env` private. Never commit database passwords, API secrets, or service-role keys.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Backend PostgreSQL connection URI |
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_JWT_MODE` | `jwks` for asymmetric signing keys, or `hs256` for legacy signing |
| `SUPABASE_JWT_SECRET` | Backend-only secret for legacy HS256 projects |
| `SUPABASE_ANON_KEY` | Public key used by the Compose frontend build |
| `FRONTEND_ORIGINS` | Comma-separated allowed frontend origins |
| `GEMINI_API_KEY` | Backend Gemini API key |
| `LLM_MODEL`, `LLM_MODEL_FALLBACK` | Primary and fallback generation models |
| `EMBEDDING_MODEL`, `EMBEDDING_DIM` | Embedding model and dimension; the database expects 768 |
| `ASSISTANT_AI_REVIEW` | `on` (default) runs Gemini tone checks; `off` returns code-only verification |
| `ASSISTANT_RATE_PER_MINUTE`, `ASSISTANT_RATE_PER_DAY` | Per-user Brand Assistant request limits |
| `VITE_API_URL` | Public production backend URL baked into the frontend build |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | Public Supabase settings for standalone frontend builds |

The example file also lists rate-limit settings. The backend logs Gemini model availability at startup. Model availability depends on the configured project and quota.

## Railway deployment

Create two services from this repository.

### Backend

- Set the root directory to `/backend` and use its Dockerfile.
- Configure `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_JWT_MODE`, `FRONTEND_ORIGINS`, and `GEMINI_API_KEY`.
- Set `SUPABASE_JWT_SECRET` only for legacy HS256 signing.
- Configure `alembic upgrade head` as the pre-deploy command after reviewing migrations and backing up the target database.
- Generate a public domain and check its `/health` endpoint.

### Frontend

- Set the root directory to `/frontend` and use its Dockerfile.
- Set `VITE_API_URL` to the backend's full HTTPS URL.
- Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` to the project URL and public key.
- Generate a public domain. Add that exact origin to the backend's `FRONTEND_ORIGINS` and redeploy as needed.

Frontend variables are embedded at build time. Rebuild after changing them. Never place a database URL, JWT secret, or service-role key in a `VITE_` variable.

In Supabase **Authentication → URL Configuration**, set the site URL to the frontend domain and allow the `/reset-password` and `/login` redirect URLs. Configure email delivery and confirmation settings for your deployment.

## Existing accounts and clients

Legacy VoiceGuard IDs can differ from Supabase Auth IDs. Migration `0012_supabase_security` stops when it finds unmapped owners. Back up the database, verify the user's identity, and explicitly map the corresponding client and workspace ownership before upgrading. Preserve client IDs so linked drafts, guides, and reviews remain attached. See [the migration guide](docs/supabase-security.md#existing-accounts).

## Tests

```bash
npm --prefix frontend ci
npm --prefix frontend run build
npm --prefix frontend test
```

For backend unit tests, install `backend/requirements.txt` in a Python 3.12 virtual environment and run `python -m pytest -q` from `backend`.

PostgreSQL integration and rate-limit tests require a disposable, migrated test database. Follow the database naming and environment requirements in [the security guide](docs/supabase-security.md#limits). Never run integration tests against production.

## Troubleshooting

- **Failed to fetch** — Check the frontend's built API URL, backend public domain, and exact CORS origin.
- **401 Unauthorized** — Check the Supabase project URL, signing mode, and the user's active session.
- **No clients after signing in** — Confirm the authenticated user's ID matches the client owner IDs. Review the legacy migration guidance before changing ownership.
- **Database connection failed** — Try the Supabase session-pooler URI, check the password encoding, and run `python -m scripts.check_database` from `backend`. The check is read-only and hides credentials.
- **AI unavailable** — Inspect backend startup logs for model access and quota errors.

## Project documentation

- [Security and deployment](docs/supabase-security.md)
- [Architecture decisions](DECISIONS.md)
- [Project context](PROJECT_CONTEXT.md)
