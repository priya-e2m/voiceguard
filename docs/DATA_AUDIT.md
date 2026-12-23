# Workspace data audit

PostgreSQL is the workspace store. The frontend calls the typed facade in
`frontend/src/services/api.ts`, implemented by `httpApi.ts`. Mutations invalidate
subscribers and broadcast to other tabs. The revision endpoint detects changes
made outside the current tab through eight-second polling.

## Data sources and calculations

| Display | Source |
| --- | --- |
| Client lists and sidebar | GET /clients; expanded draft trees use GET /clients/{id}/drafts |
| Landing totals | GET /stats counts clients, rules and reviews |
| Guide and rule counts | GET /clients/{id}/guides and /rules; guide counts come from related chunks and rules, active rules are scoped to the active guide |
| Guide text and sections | GET /clients/{id}/guides/{guide}/text and /chunks |
| Ingestion progress and metrics | GET /clients/{id}/guides/{guide}/ingestion reads ingestion jobs and steps |
| Draft counts and status | GET /clients/{id}/workspace groups drafts by status; active totals exclude archived drafts |
| Draft version and review counts | GET /clients/{id}/drafts counts versions and reviews per draft |
| Score and review history | GET /clients/{id}/drafts and GET /reviews?client_id={id}; review score starts at 100 and deducts 10 per code issue and 5 per AI issue |
| Score trend | GET /clients/{id}/workspace groups review scores by creation date and averages each day |
| Issue chart | GET /clients/{id}/workspace groups suggestions by issue type |
| Activity | GET /clients/{id}/activity reads activity events; relative timestamps refresh every minute |
| Version history | GET /clients/{id}/drafts/{draft}/versions |
| Retrieval results | POST /clients/{id}/retrieval-test embeds the query and searches within the client |
| Setup progress | GET /setup reads the versioned setup state and each guide's ingestion job |

Score charts represent the score at review time. Accepted suggestions update the
current draft score. Rules, chunks, suggestions, versions and activity are created
by the application services during setup.

## Boundaries

Draft lookup filters by both client and draft IDs. Guide text, chunks and ingestion
lookups filter by client and guide IDs. Retrieval filters by client before ranking.
Review and suggestion IDs are global API identifiers. This application currently
has no authentication or tenant authorization layer.

## Removed sources

The line inventory below refers to the previous Git revision. Client examples,
drafts, versions, activity, static marketing statistics and fixed client IDs were
replaced by the queries above. The local IndexedDB engine and its seed were removed.
Provider fallbacks remain on the backend and are labelled “Demo reviewer”.

| Previous file | Lines | Replacement |
| --- | --- | --- |
| frontend/src/main.tsx | 1, 4, 6 | Live API queries and empty states |
| frontend/src/services/api.ts | 10, 13, 27, 28, 29, 31, 32, 33, 39, 40, 41, 42, 43, 45, 46, 47, 48, 50, 51, 52, 53, 59, 60, 64, 65, 66, 70, 105, 106, 107, 108, 109, 110, 111, 112, 113 | Live API queries and empty states |

## Current source locations

| File | Symbols and lines |
| --- | --- |
| frontend/src/services/api.ts | interface DataApi 13; class RateLimitError 11 |
| frontend/src/services/httpApi.ts | async globalStats 45; async workspaceStats 62; async drafts 66; async getGuides 75; async getIngestionStatus 76 |
| frontend/src/services/live.ts | function startLive 10; function useLiveData 17 |
| frontend/src/main.tsx | const revision 141; Start from an existing draft 1497; function SettingsPage 1821; function VoiceGuardRoutes 1794 |
| frontend/src/components/ClientSidebarTree.tsx | function TreeDrafts 13 |
| frontend/src/components/ClientWorkspaceView.tsx | const revision 39; Download current guide 199 |
| frontend/src/components/DraftWorkspaceView.tsx | const revision 35; function applySuggestion 166 |
| frontend/src/components/InsightsPanel.tsx | function InsightsPanel 8 |
| frontend/src/public/Pages.tsx | function LiveStats 112; function ClientsPage 78 |
| frontend/src/public/Public.tsx | function ReviewPreview 11 |
| frontend/src/public/Sections.tsx | function ListRow 76 |
| backend/app/routers/workspaces.py | def get_workspace_stats 76; def list_drafts 146; def review_workspace_draft 314 |
| backend/app/main.py | def data_revision 49; def global_stats 63; def setup_status 70 |
| backend/app/services/workspace_setup.py | def run_setup 48; def start_setup 138 |
| backend/app/services/ingestion.py | def run_ingestion_pipeline 198 |

## Verification

The production frontend build and guard passed. Frontend tests passed (15), and backend tests passed (24). A disposable PostgreSQL database produced seven clients, fourteen drafts and twelve reviews after retrying a Gemini 503. The initial attempt also exposed a Gemini schema incompatibility, which was corrected. The disposable database was removed.

The isolated API flow verified client creation, seven ingestion steps, draft versions, review suggestions, cross-client 404 responses and archive counts. The live localhost dashboard and a guide page were inspected. Cross-tab behavior and live progress during an upload were not independently observed in two browser tabs.
