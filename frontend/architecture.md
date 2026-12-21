# Architecture and design

## Stack and organization
React 18, TypeScript, Vite, React Router and lucide-react. API calls and typed mock data live in `src/services/api.ts`; `VITE_API_URL` selects the backend and `VITE_USE_MOCK=true` activates deterministic demos. Pure review transformations live in `src/lib`; route-level UI and reusable review elements live in `src/components`; local draft recovery is browser localStorage only. No server/database is provisioned. Preview runs on 3000.

## Design
Minimal calm SaaS: indigo/slate accents, white surfaces, thin dividers, generous whitespace, compact sans-serif typography, restrained status colors. Keep the left navigation and two-column review layout, with collapsible/stacked layout on smaller screens. Interactions favor direct text edits, explicit statuses, reversible actions, visible focus and gentle state transitions. No decorative imagery.

## Brand essence
Brand Voice Guardian helps content teams apply a client's brand guide directly to a draft. Precise, calm, trustworthy. Microcopy is concise and specific, e.g. “3 pending · 1 accepted” and “This suggestion no longer matches the draft.”
