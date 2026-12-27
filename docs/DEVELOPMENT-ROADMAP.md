# Development Roadmap — Discord Archive Explorer

> **Status:** Revised for **Architecture A — Local Backend + Discord Bot (BYOB)**. Implementation of Phase 1 requires explicit user approval.

| Phase | Title | Status | Complexity |
|---|---|---|---|
| Phase 0 | Architecture Revision | ✅ Complete (awaiting approval) | Low |
| Phase 1 | Monorepo Foundation | ⏳ Pending | Medium |
| Phase 2 | Discord Integration | ⏳ Pending | Medium–High |
| Phase 3 | Extraction Engine | ⏳ Pending | High |
| Phase 4 | Archive Explorer | ⏳ Pending | Medium–High |
| Phase 5 | Export | ⏳ Pending | Medium |
| Phase 6 | Security & Release | ⏳ Pending | Medium |

---

## Phase 0 — Architecture Revision ✅
- **Objective:** Finalize BYOB local-backend architecture, research official Discord API constraints, and establish security/extraction/integration specifications before writing code.
- **Deliverables:** `docs/ARCHITECTURE.md`, `docs/SECURITY.md`, `docs/EXTRACTION-ENGINE.md`, `docs/DISCORD-INTEGRATION.md`, `docs/DEVELOPMENT-ROADMAP.md`, `docs/AGENT-SKILLS.md`, updated `README.md`, and verified Codebase Memory index.
- **Acceptance criteria:** All docs reviewed and consistent with BYOB decisions; zero app code or dependencies added; no commits/pushes made.
- **Dependencies:** Official Discord Developer Documentation; Codebase Memory MCP.
- **Complexity:** Low.

## Phase 1 — Monorepo Foundation
- **Objective:** Scaffold the monorepo skeleton (`apps/web`, `apps/local-server`, `shared/types`) with strict TypeScript and baseline local server security.
- **Deliverables:** Workspace `package.json`, `.gitignore`, React + Vite + Tailwind + shadcn/ui shell (`apps/web`), Express server bound strictly to `127.0.0.1` with CORS/Origin protection (`apps/local-server`), shared types (`shared/types`), health-check communication, initial dark-mode dashboard shell.
- **Acceptance criteria:** Both frontend and backend build cleanly with strict TypeScript; `apps/local-server` rejects non-loopback bind and disallowed `Origin` headers; frontend connects to local health endpoint.
- **Dependencies:** Phase 0 approval; Node.js & npm.
- **Complexity:** Medium.

## Phase 2 — Discord Integration
- **Objective:** Implement safe BYOB bot connection lifecycle and read-only guild/channel discovery.
- **Deliverables:** Backend-only token configuration (in-memory, replace/clear actions, redacted logging), Discord.js client manager, `MESSAGE_CONTENT` intent validation (`4014` handling), guild & channel discovery, `VIEW_CHANNEL`/`READ_MESSAGE_HISTORY` permission checks, UI connection flow.
- **Acceptance criteria:** Token is never sent back to frontend or written to browser storage/logs; invalid token and missing intent produce clear actionable errors; accessible guilds/channels list accurately with permission flags.
- **Dependencies:** Phase 1.
- **Complexity:** Medium–High.

## Phase 3 — Extraction Engine
- **Objective:** Build reliable, rate-limit-compliant, cancellable message archiving across channels and threads.
- **Deliverables:** `before`-cursor pagination (`limit=100`), multi-channel sequential queue, active & public archived thread/forum post discovery, message/author/attachment normalization, deduplication, `Retry-After` handling, progress updates, cancellation (`AbortController`), in-memory resume cursor, soft memory warning threshold.
- **Acceptance criteria:** Correctly archives multi-page channels and threads using mocked/test guild data; handles `403`, `404`, `429`, and cancellation cleanly without crashing or looping on invalid requests.
- **Dependencies:** Phase 2.
- **Complexity:** High.

## Phase 4 — Archive Explorer
- **Objective:** Deliver a responsive, desktop-like interface for browsing and filtering extracted archives.
- **Deliverables:** Server/channel/thread sidebar explorer, chronological chat viewer with message grouping and pagination/virtualization, keyword search, date range filter, author filter, attachment metadata display (no auto-download), clear-archive control.
- **Acceptance criteria:** Smooth rendering on large synthetic message sets; zero unsafe HTML injection; displays accurate derived statistics and honest limitation notices (e.g., expiring attachment URLs).
- **Dependencies:** Phase 3.
- **Complexity:** Medium–High.

## Phase 5 — Export
- **Objective:** Enable local generation of clean, portable archive exports in three formats.
- **Deliverables:** JSON export (normalized IDs/UTC timestamps), CSV export (UTF-8, RFC 4180 escaping), standalone HTML export (responsive, zero external runtime deps, strict HTML escaping), chunked/streamed handling for large archives.
- **Acceptance criteria:** Exported files open cleanly in standard tools; special characters, Unicode/emoji, and XSS payloads (`<script>`, quotes, newlines) are safely escaped in CSV and HTML.
- **Dependencies:** Phase 4 (and backend archive service from Phase 3).
- **Complexity:** Medium.

## Phase 6 — Security & Release
- **Objective:** Audit security guarantees, verify extraction/export reliability, and prepare final local-run build and user docs.
- **Deliverables:** Security checklist verification (token handling, `127.0.0.1` binding, CORS/Origin/CSRF, least privilege), extraction & malformed-response tests, performance/memory profiling on large datasets, production build verification, finalized `README.md` user guide.
- **Acceptance criteria:** All security checks pass; automated test suite passes; `npm run build` succeeds for both `apps/web` and `apps/local-server`; documentation matches actual implementation.
- **Dependencies:** Phases 1–5.
- **Complexity:** Medium.
