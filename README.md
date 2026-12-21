# Brand Voice Guardian

An AI content reviewer that checks a writer's draft against **one specific client's** brand guide—combining deterministic Python hard-rule checks with client-isolated RAG + Gemini AI review.

## Quick Start (`docker compose up`)

1. Copy `.env.example` to `.env` and set `GEMINI_API_KEY`:
   ```bash
   cp .env.example .env
   ```
2. Start PostgreSQL (`pgvector`), FastAPI backend (runs Alembic migrations + seed automatically), and Vite frontend:
   ```bash
   docker compose up --build
   ```
3. Open:
   - Frontend: `http://localhost:5173`
   - Backend API docs: `http://localhost:8000/docs`

## Environment Variables

See [`.env.example`](.env.example) for all variables:
- `DATABASE_URL` — PostgreSQL connection string (`postgresql+psycopg2://...`)
- `GEMINI_API_KEY` — Google Gemini API key
- `EMBEDDING_MODEL` — e.g. `text-embedding-004`
- `EMBEDDING_DIMENSION` — `768`
- `LLM_MODEL` — e.g. `gemini-2.0-flash`
- `CORS_ORIGINS` — comma-separated allowed frontend origins
- `VITE_API_URL` — backend URL for the frontend

## Demo Script (4 Steps)

1. **Select a Client**: Choose **GlowNest** (Skincare), **FinEdge** (Finance), or **RebelFit** (Fitness).
2. **Paste a Draft**: Paste a sample draft from `seed/sample_drafts/drafts.json` (e.g., `"Glownest is here with a miracle serum! Buy now before it's gone! You will see instant overnight results, guaranteed."`) and click **Review Draft**.
3. **Inspect Code vs. AI Issues**:
   - `code` issues catch `"Glownest"` (casing) and `"miracle"` / `"guaranteed"` (banned words) with exact regex offsets.
   - `ai` issues catch `"Buy now before it's gone!"` (aggressive sales language) and `"You will see instant overnight results, guaranteed."` (immediate-result promise), quoting GlowNest's guide verbatim.
4. **Accept/Dismiss & Finalize**: Accept or dismiss each suggestion, then save the final draft.

## Client Workspaces & Draft Versioning

Each client has an isolated workspace (`/clients/{id}/workspace`) with:
- **Draft Management**: Create, search, filter, sort, and archive drafts (`/clients/{id}/drafts`).
- **Append-Only Version History**: Every edit, accepted suggestion, rewrite, or restore is tracked in `draft_versions` with 60-second autosave collapsing for consecutive manual edits.
- **Diff & Restore**: Compare any two versions with unified diffs (`/diff?from=1&to=3`) and restore prior versions as new append-only versions (`/versions/{v}/restore`).
- **Activity Feed**: Paginated audit trail of draft creation, reviews, suggestion acceptances, restores, and archives (`/clients/{id}/activity`).

## Screenshots

> _Placeholder: Add UI screenshots here once the frontend UI is integrated._

## Deployment (Railway + Vercel)

### Backend + PostgreSQL on Railway
1. Create a Railway project and add a **PostgreSQL** service with the `pgvector` extension enabled (`pgvector/pgvector:pg16`).
2. Add a service from `backend/` using `backend/Dockerfile`.
3. Set environment variables (`DATABASE_URL`, `GEMINI_API_KEY`, `EMBEDDING_MODEL`, `LLM_MODEL`, `CORS_ORIGINS`).
4. Set the start command to:
   ```sh
   alembic upgrade head && uvicorn app.main:app --host 0.0.0.0 --port $PORT
   ```

### Frontend on Vercel
1. Import the repository in Vercel with **Root Directory** set to `frontend`.
2. Set `VITE_API_URL` to your Railway backend URL.
3. Deploy (`npm run build` outputs to `dist/`).

## Git Workflow (PRs, Staging & Merging)

This repository is organized with feature branches so you can practice raising Pull Requests and merging through `staging` into `main`:

- `main` — production-ready baseline
- `staging` — integration/pre-release branch
- Feature branches:
  - `feature/project-setup`
  - `feature/database-ingestion`
  - `feature/hard-rule-engine`
  - `feature/ai-reviewer`
  - `feature/review-history`
  - `feature/deployment-ci`
  - `feature/verified-rewrite`
  - `feature/client-workspaces`

To practice:
1. Open a Pull Request on GitHub from a `feature/*` branch into `staging`.
2. Review the diff, ensure CI passes, and merge into `staging`.
3. Open a Pull Request from `staging` into `main` to release.
