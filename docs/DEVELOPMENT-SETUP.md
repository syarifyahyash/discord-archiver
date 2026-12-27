# Development Setup — Discord Archive Explorer

Guide for setting up and running the **Discord Archive Explorer** monorepo locally.

## 1. Prerequisites

- **Node.js:** `>= 20.11.0` (tested in this repository with `v26.13.1`; Active LTS is recommended for general contributors).
- **npm:** `>= 10` (bundled with Node.js; tested with `11.20.0`).
- **Git:** For working with the repository.

> All commands below must be executed from the repository root (`discord-archiver`).

## 2. Repository Layout

```text
discord-archiver/
├── apps/
│   ├── web/              # React + Vite + TypeScript + Tailwind CSS frontend
│   └── local-server/     # Node.js + Express + TypeScript local backend (127.0.0.1)
├── shared/
│   └── types/            # Shared TypeScript API contracts
├── docs/                 # Architecture, security, integration & setup docs
├── package.json          # npm workspaces root manifest
├── tsconfig.base.json    # Strict shared TypeScript compiler defaults
├── .env.example          # Safe environment variable reference
└── .gitignore
```

## 3. Installation

```bash
npm install
```

This installs dependencies across all npm workspaces (`shared/*` and `apps/*`) locally inside the repository. No global packages are required.

## 4. Development Commands

Build shared types first on a fresh clone (handled automatically by `npm run build` / `npm run typecheck`):

```bash
# Build shared types (required before first dev run if dist/ is missing)
npm run build --workspace=@discord-archiver/shared-types

# Start both local backend (127.0.0.1:3001) and Vite frontend (127.0.0.1:5173)
npm run dev

# Start individually
npm run dev:server
npm run dev:web
```

In development, the Vite dev server proxies `/api/*` requests directly to `http://127.0.0.1:3001`. The frontend uses relative `/api` paths.

## 5. Build, Typecheck & Test Commands

```bash
# Typecheck all workspaces
npm run typecheck

# Production build for shared types, local server, and web app
npm run build

# Run backend and frontend automated test suites
npm run test
```

## 6. Environment Configuration

Copy `.env.example` to `.env` if you need to override defaults (never commit `.env`):

- `HOST`: Must remain `127.0.0.1`. The backend explicitly refuses non-loopback addresses such as `0.0.0.0`.
- `PORT`: Local backend port (default `3001`).
- `NODE_ENV`: `development`, `production`, or `test`.
- `ALLOWED_ORIGINS`: Comma-separated list of permitted browser origins in development.

No Discord Bot Token variable is used in Phase 1.

## 7. Local Server Architecture

- **Development:** Vite serves the React UI on `http://127.0.0.1:5173` and proxies `/api` to Express on `http://127.0.0.1:3001`.
- **Production (planned):** Express can serve the static `apps/web/dist` bundle directly on the same origin (`http://127.0.0.1:<PORT>`), eliminating cross-origin requests completely.
- **Security:** `Host` header allowlist (`127.0.0.1`, `localhost`), strict `Origin` allowlist (no wildcard CORS), custom client header (`x-dae-client`) + JSON content-type enforcement for mutating requests, and centralized error handling.

## 8. Troubleshooting

- **`Backend Disconnected` in Dashboard:** Ensure `npm run dev:server` (or `npm run dev`) is running and nothing else occupies port `3001`.
- **`HOST must be "127.0.0.1"` error on startup:** Remove any override setting `HOST=0.0.0.0` or an external interface IP.
- **Missing `@discord-archiver/shared-types` module error:** Run `npm run build --workspace=@discord-archiver/shared-types` once after cloning.
