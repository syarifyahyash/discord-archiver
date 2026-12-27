# Architecture — Discord Archive Explorer

> **Status:** Revised to **Architecture A — Local Backend + Discord Bot (BYOB)** during Phase 0 Revision. No application code or monorepo packages have been created yet.
>
> *Note:* The earlier client-side Discord Data Package ZIP design ([DATA-PACKAGE-STRUCTURE.md](DATA-PACKAGE-STRUCTURE.md)) is retained solely as a superseded historical reference.

## 1. High-Level Architecture

Discord Archive Explorer is a **local-first web application** consisting of a React frontend and a local Node.js/Express backend running on the user's own computer. Users supply their own Discord Bot Token (**BYOB — Bring Your Own Bot**) so the app can archive messages from **all members** in authorized guild channels, not just the user's own sent messages.

```text
Discord Archive Explorer
│
├── React Frontend (apps/web)
│   ├── Dashboard
│   ├── Server Explorer
│   ├── Channel Explorer
│   ├── Archive Viewer
│   ├── Search & Filters
│   └── Export Interface
│
├── Local Backend (apps/local-server — Express on 127.0.0.1)
│   ├── Configuration
│   ├── API Routes
│   ├── Discord Bot Service (Discord.js)
│   ├── Guild & Channel Discovery
│   ├── Extraction Engine
│   ├── Archive Service (in-memory MVP)
│   └── Export Service
│
└── Discord API
    └── User-owned Discord Bot (BYOB)
```

### Request & Data Flow

```mermaid
flowchart LR
  UI["React Frontend\n(apps/web)"] <-->|"Local HTTP / SSE\n127.0.0.1 only"| API["Express Local Server\n(apps/local-server)"]
  API -->|"Discord.js\n(Bot Token backend-only)"| Discord["Discord REST & Gateway API"]
  API --> Store["In-Memory Archive Store\n(MVP, no DB)"]
  Store --> Export["Export Service\n(JSON / CSV / Standalone HTML)"]
```

## 2. Final Technology Stack

| Layer | Decision |
|---|---|
| Architecture | A — Local Backend + Discord Bot (BYOB) |
| Target Usage | All authorized servers |
| Frontend | React + Vite + TypeScript (strict mode) |
| Backend | Node.js + Express + TypeScript (strict mode) |
| Discord Integration | Discord.js |
| Styling | Tailwind CSS |
| UI Components | shadcn/ui |
| Icons | Lucide React |
| State Management | Zustand |
| Date Utilities | date-fns |
| Database | None for MVP |
| Storage | Temporary in-memory storage |
| Export | JSON, CSV, standalone HTML |
| Deployment | Local-first on user's machine |

## 3. Planned Monorepo Structure

> **Planning only:** These directories are **not** created yet. Physical initialization begins in Phase 1 upon approval.

```text
discord-archiver/
├── apps/
│   ├── web/              # React + Vite + TypeScript frontend
│   └── local-server/     # Node.js + Express + TypeScript + Discord.js backend
├── shared/
│   └── types/            # Shared TypeScript contracts (API DTOs, archive schema)
├── docs/                 # Project documentation & specs
├── package.json          # Workspace root manifest (planned)
└── .gitignore            # Must ignore node_modules, dist, .env*, local configs
```

## 4. Core Component Responsibilities

- **`apps/web`:** Renders UI, triggers typed local API calls, displays extraction progress, provides client-side search/filter over loaded archive views, and initiates exports. Never sees or stores the Bot Token.
- **`apps/local-server`:** Binds strictly to `127.0.0.1`, manages the Discord.js client lifecycle, validates permissions and intents, executes paginated extraction with rate-limit compliance, holds normalized archive data in memory for MVP, and generates/streams exports.
- **`shared/types`:** Defines shared domain types (`GuildSummary`, `ChannelSummary`, `NormalizedMessage`, `AttachmentMeta`, `ExtractionJobStatus`, `ExportOptions`, and API response envelopes) so frontend and backend stay in sync without duplication.

## 5. Key Design Decisions & Verified Constraints

1. **No database in MVP:** Keeps installation zero-config and avoids persisting sensitive chat history on disk by default. Tradeoff: archives live in RAM and reset when the local server restarts unless exported.
2. **No cloud backend / no shared bot:** Eliminates central hosting costs, privacy liability, and Discord bot verification bottlenecks.
3. **Least-privilege bot:** Only `VIEW_CHANNEL` (`1024`) and `READ_MESSAGE_HISTORY` (`65536`) = **`66560`** required by default. See [SECURITY.md](SECURITY.md).
4. **No write actions to Discord:** The backend provides read-only archiving endpoints and never exposes generic Discord API proxying.
5. **Honest API boundaries:** Deleted messages, inaccessible channels, edit history, and expired CDN links are explicitly documented as unsupported/limited. See [EXTRACTION-ENGINE.md](EXTRACTION-ENGINE.md) and [DISCORD-INTEGRATION.md](DISCORD-INTEGRATION.md).

## 6. Related Documentation

- [Security Architecture](SECURITY.md)
- [Extraction Engine Specification](EXTRACTION-ENGINE.md)
- [Discord Integration & BYOB Guide](DISCORD-INTEGRATION.md)
- [Development Roadmap](DEVELOPMENT-ROADMAP.md)
- [Agent Skills Audit](AGENT-SKILLS.md)
- [Legacy Data Package Notes (Superseded)](DATA-PACKAGE-STRUCTURE.md)
