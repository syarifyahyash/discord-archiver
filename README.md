# Discord Archive Explorer

A local-first, desktop-like web application for extracting, exploring, searching, and exporting message history from authorized Discord servers using **your own Discord Bot (BYOB — Bring Your Own Bot)**.

> **Status:** Phase 1 (Monorepo Foundation) complete. Run `npm install` and `npm run dev` to start the local dashboard and backend health server. Discord Bot integration starts in Phase 2. See [docs/DEVELOPMENT-SETUP.md](docs/DEVELOPMENT-SETUP.md) and [docs/DEVELOPMENT-ROADMAP.md](docs/DEVELOPMENT-ROADMAP.md).

## Key Features (Planned)

- **Full-channel message archiving:** Captures messages from **all members** in authorized channels, announcement channels, threads, and forum posts — not only your own sent messages.
- **BYOB (Bring Your Own Bot):** Connects through your own Discord Application & Bot token via Discord.js. No shared developer bot, no user tokens, no self-bots.
- **Local-first architecture:** Runs strictly on your computer (`127.0.0.1`). No cloud backend, no telemetry, and no database required for MVP (temporary in-memory storage).
- **Archive Explorer UI:** Browse guilds, channels, and threads with chronological chat viewing, search, date/author filtering, and attachment metadata.
- **Portable Exports:** Export extracted archives to **JSON**, **CSV** (UTF-8), and **standalone escaped HTML**.

## How BYOB Works

1. Create a Discord Application and Bot in the Discord Developer Portal.
2. Enable the **Message Content Intent** (`MESSAGE_CONTENT`).
3. Invite the bot with least-privilege permissions: `View Channels` + `Read Message History` (bitfield **`66560`**).
4. Enter your Bot Token into the local app (sent only to your local Express backend on `127.0.0.1`).
5. Select authorized servers/channels, run extraction, explore results, and export locally.

See the step-by-step guide in [docs/DISCORD-INTEGRATION.md](docs/DISCORD-INTEGRATION.md).

## Technology Stack

| Layer | Technology |
|---|---|
| Frontend | React + Vite + TypeScript (strict), Tailwind CSS, shadcn/ui, Lucide React, Zustand, date-fns |
| Backend | Node.js + Express + TypeScript (strict), bound to `127.0.0.1` |
| Discord Integration | Discord.js |
| Storage (MVP) | Temporary in-memory (no database) |
| Export | JSON, CSV, standalone HTML |

## Security Notes

- Bot tokens are handled **only** by the local backend — never sent to the frontend, browser storage, logs, or Git.
- The local server binds strictly to `127.0.0.1` with explicit Origin/CORS validation and read-only Discord routes (no send/edit/delete endpoints or generic proxy).
- Full details: [docs/SECURITY.md](docs/SECURITY.md).

## Known Discord API Limitations

- Deleted messages cannot be recovered.
- Channels missing `VIEW_CHANNEL` or `READ_MESSAGE_HISTORY` cannot be extracted.
- Private archived threads require optional `MANAGE_THREADS` or explicit bot membership.
- Message edit history is not exposed by standard REST message endpoints.
- Attachment CDN URLs are signed links that expire over time; automatic binary downloads are out of scope for MVP.

## Documentation

- [Development Setup](docs/DEVELOPMENT-SETUP.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Security Architecture](docs/SECURITY.md)
- [Extraction Engine Specification](docs/EXTRACTION-ENGINE.md)
- [Discord Integration & BYOB Guide](docs/DISCORD-INTEGRATION.md)
- [Development Roadmap](docs/DEVELOPMENT-ROADMAP.md)
- [Agent Skills Audit](docs/AGENT-SKILLS.md)
- [Legacy Data Package Notes (Superseded)](docs/DATA-PACKAGE-STRUCTURE.md)

## License

See [LICENSE](LICENSE).
