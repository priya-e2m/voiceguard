# Loading states and cached data

## Implemented

- The shared skeleton primitive uses the existing theme surface and radius tokens. Its shimmer stops for reduced-motion preferences. Skeleton shapes are decorative, and each loading region announces its busy state.
- A loading hook delays skeleton display by 150 ms, keeps a displayed skeleton visible for 300 ms, and reports a timeout after 15 seconds.
- The auth session check, client dashboard, workspace draft list, activity feed, insights, guide section list, editor, review history, guide ingestion tracker, client sidebar draft list, and Manage clients view use first-load skeletons.
- Drafts and activity keep already loaded rows visible during refreshes. They show a small updating message and provide retryable errors when the first request fails.
- Empty states remain separate from loading and error states.
- Main client directory and workspace statistics use TanStack Query. The directory is stored without brand voice text. Workspace statistics contain aggregate counts and scores. Draft, activity, and review queries are user scoped and remain in memory only.
- An offline banner appears when the browser loses its network connection.
- Query keys are scoped to the signed-in user. The app version is the persistence buster. Cache data is cleared on logout and account deletion, and deleted client keys are removed.
- IndexedDB storage falls back to a per-tab memory store when browser storage is unavailable.

## Cache policy

| Query | In-memory cache | Persisted |
| --- | --- | --- |
| Client directory metadata | Yes | Yes, user-scoped |
| Workspace aggregate stats | Yes | Yes, user-scoped |
| Drafts and editor data | Yes | No |
| Activity descriptions | Yes | No |
| Review history and suggestions | Yes | No |
| Ingestion progress and rate-limit state | No persistence | No |

Persistence is opt-in through TanStack Query metadata. Keys containing auth, token, session, draft, editor, ingestion, rate-limit, review, or history are excluded even if marked for persistence.

The current persisted keys are `queryKeys.clients(userId)` and `queryKeys.workspaceStats(userId, clientId)`. The query key factory also defines user-scoped keys for client details, drafts, draft versions, rules, guides, activity, and review history.

## Remaining work

- Rules tables and version drawers have skeleton components, but those shapes are not yet wired into their pages. Score rings are present in the component library for future use.
- Workspace header and tabs are not currently replaced by skeletons. The editor uses a page skeleton during its draft request.
- Route-level lazy loading, Suspense page fallbacks, route prefetching, and disabling network actions while offline are not implemented.
- Optimistic updates and per-button progress indicators for all mutations still need a pass.
- Automated tests cover cache namespaces, clearing one user's cache, memory fallback, safe-query filtering, draft and activity first-load states, background refresh display, empty states, and retryable errors. They do not cover every page, auth transitions, accessibility announcements, or reduced motion.
- Lighthouse layout-shift measurements and the Slow 3G browser walkthrough have not been recorded.

## Verification

The frontend production build and test suite pass (35 tests). The production build reports existing Zod annotation warnings and a JavaScript bundle size warning above 500 kB.
