# Brand Voice Guardian: Project Context

AI content reviewer: a writer opens a client workspace, writes a draft, and gets feedback
tied to exact rules in that client's brand guide, with a suggested fix for each issue.

## Core rules
- Client isolation: a client's data (drafts, rules, guide chunks) never mixes with another's.
- Hard rules (banned words, product-name spelling, max length) are checked in code (Python regex).
- Soft rules (tone, claims) are checked by AI using retrieved client guide chunks.
- Writers accept or dismiss each suggestion; final text is saved.

## Stack
Frontend: React + TypeScript + Vite, Tailwind, shadcn/ui, Lucide, TipTap, React Router, TanStack Query, Sonner.
Backend: FastAPI, PostgreSQL + pgvector. API calls live in frontend/src/services/.

## Pages
1. Client dashboard   2. Client workspace (Drafts, Activity, Brand guide, Rules, Insights)
3. Draft review editor (main page)   4. Compare clients   5. Review history

## Key features
- Highlighted violations at exact offsets (amber = code check, purple = AI check, green = accepted)
- Suggestion cards: rule quote, explanation, editable fix, Accept / Dismiss / Undo
- Version history per draft, restore, diff
- Verified Rewrite: AI rewrites, code re-checks the result, verified badge
- Brand Score, "Not reviewed yet" state before any review (never show a fake score)

## Layout
Three columns on the editor: left sidebar (navigation + clients), main editor, right suggestions panel.

## Rules for the agent
- Use mock JSON first (src/services/mock.ts). Do not call the backend until told.
- Reusable components, no duplicated code. Include loading, empty, success and error states.
- Do not copy any reference's branding, logos or assets.
