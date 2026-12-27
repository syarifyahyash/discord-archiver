# Security Architecture — Discord Archive Explorer

> **Status:** Local-server baseline controls implemented in Phase 1 (`127.0.0.1` binding enforcement, `Host`/`Origin` allowlists, `x-dae-client` custom header + JSON content-type checks, security headers). Bot Token and Discord integration controls begin in Phase 2.

## 1. Security Model Overview

Discord Archive Explorer uses **Architecture A: Local-First Backend + User-Owned Discord Bot (BYOB)**. The application runs strictly on the user's own computer. There is **no cloud backend**, no shared developer bot token, and no remote storage of tokens or archived messages.

```mermaid
flowchart LR
  User["User Browser\n(http://localhost:<web-port>)"] -->|"Strict CORS + Origin check\nNo Bot Token sent"| LocalServer["Local Express Server\n(127.0.0.1:<api-port>)"]
  LocalServer -->|"Bot Token in backend memory only\n(or git-ignored local config)"| DiscordAPI["Discord REST & Gateway API"]
  LocalServer -.->|"No telemetry / no cloud upload"| Nowhere["Blocked"]
```

## 2. Bot Token Protection

The user's Discord Bot Token grants API access to every guild the bot belongs to and must be treated as a high-value secret.

Mandatory controls:

1. **Backend-only processing:** Bot tokens are accepted, held, and used exclusively by `apps/local-server`.
2. **Never returned to frontend:** API responses must never echo the raw token (return only connection status, bot username/ID, or a masked boolean such as `hasToken: true`).
3. **No browser storage:** Never store tokens in `localStorage`, `sessionStorage`, IndexedDB, cookies, or Zustand persisted state.
4. **No logging:** Redact `Authorization` headers and token fields from Express logs, error serializers, and console output.
5. **No version control:** Never commit tokens to Git. Local optional config files (e.g., `.env.local` or `local-config.json`) must be explicitly listed in `.gitignore`.
6. **Replace & clear lifecycle:** Provide explicit local endpoints/UI actions to replace or clear the active bot token and destroy the Discord.js client session.
7. **No Discord user tokens or self-bots:** User account tokens, cookies, and automated user accounts violate Discord's Terms of Service and are strictly forbidden.

> **Note:** Clearing an in-memory variable in Node.js releases references so garbage collection can reclaim the memory; the app must not claim cryptographic erasure from physical RAM.

## 3. Local Server Protection

Because the backend runs on the user's machine and accepts requests from a local web UI, it must defend against cross-origin browser attacks (CSRF, DNS rebinding, malicious websites probing localhost ports).

1. **Loopback-only binding:** Bind Express strictly to **`127.0.0.1`** (never `0.0.0.0` or `::`).
2. **Strict CORS allowlist:** Allow only the explicitly configured local frontend origin(s) (e.g., `http://localhost:5173` during development or the local served origin in production builds). Never use `Access-Control-Allow-Origin: *`.
3. **Origin / Host validation:** Reject state-changing requests (`POST`, `DELETE`, `PUT`, `PATCH`) whose `Origin` header does not match the allowlisted origin or whose `Host` header is unexpected (mitigates CSRF and DNS rebinding).
4. **CSRF mitigation:**
   - In Phase 1 (read-only `/api/health` and `/api/info`), the server requires `Origin` allowlisting, strict `Content-Type: application/json` media-type checking, and the static custom header `x-dae-client` on mutating requests to trigger CORS preflight and block simple HTML form CSRF.
   - **Important distinction:** `x-dae-client` is a **static custom header**, **not** a secret CSRF token. It does not authenticate local clients.
   - **Phase 2 implementation:** An ephemeral in-memory session (`HttpOnly; SameSite=Strict; Path=/` cookie, `Secure` configurable via `COOKIE_SECURE=true`) paired with a cryptographically random, session-bound CSRF token (`x-csrf-token`, verified with `timingSafeEqual`) is now enforced on state-changing Discord routes (`POST /api/discord/connect`, `POST /api/discord/disconnect`). The CSRF token is retrieved via `GET /api/session/bootstrap` and held only in frontend module memory. Phase 3 archives and extraction jobs are also bound to the creating session; archive reads remain available after Discord disconnect but never across sessions.
5. **No generic Discord proxy:** Do not expose a pass-through endpoint such as `/api/proxy?url=...` or arbitrary Discord REST forwarding. Expose only narrowly scoped, typed endpoints (e.g., status, guilds, channels, extraction job control, archive read/export).
6. **Read-only Discord access:** Never expose endpoints that send, edit, delete, or react to Discord messages, or modify roles/channels/servers.
7. **Input validation:** Validate guild IDs, channel IDs (Snowflake regex `/^\d{17,20}$/`), pagination params, and date ranges on every route.

## 4. Least Privilege (Discord Bot Permissions)

The recommended minimum permission bitfield for inviting the user's bot is **`66560`** (`0x10400`):

| Permission | Bit Shift | Decimal | Hex | Reason |
|---|---|---|---|---|
| `VIEW_CHANNEL` | `1 << 10` | `1024` | `0x400` | Required to view guild channels and access `GET /channels/{id}/messages`. |
| `READ_MESSAGE_HISTORY` | `1 << 16` | `65536` | `0x10000` | Required to read historical messages; without it Discord returns an empty array. |

### Explicitly Excluded Permissions

Never request these permissions in the default invite link:
- `ADMINISTRATOR`
- `MANAGE_GUILD` (Manage Server)
- `MANAGE_MESSAGES`
- `MANAGE_ROLES`
- `SEND_MESSAGES`

### Optional Permissions (Not Requested by Default)

| Permission | Feature Impact | Default |
|---|---|---|
| `CONNECT` (`1 << 20`) | Required by Discord to fetch messages from text-in-voice channels. | Optional / not requested |
| `MANAGE_THREADS` (`1 << 34`) | Required to list *archived private* threads via `GET /channels/{id}/threads/archived/private`. | Optional / not requested |

Reference: [Discord Permissions Documentation](https://discord.com/developers/docs/topics/permissions)

## 5. Content Security & Export Safety

- **Untrusted content:** All message content, usernames, channel names, and attachment filenames are treated as untrusted input.
- **No raw HTML injection:** React renders text safely by default; never use `dangerouslySetInnerHTML` on message data.
- **Standalone HTML export escaping:** Escape `&`, `<`, `>`, `"`, and `'` for all interpolated strings in exported HTML files.
- **URL scheme validation:** Only render links with validated `http:` or `https:` schemes. Never allow `javascript:` or `data:` links.
- **No automatic remote media fetching:** Do not auto-download or auto-embed third-party/Discord CDN attachment URLs during MVP archiving to avoid unnecessary outbound traffic and expired-link errors.

## 6. Dependency & Operational Hygiene

- Keep `apps/local-server` and `apps/web` dependencies minimal and pinned via lockfile.
- Run security checks (`npm audit`) before Phase 6 release.
- Never execute shell scripts or binaries from outside the repository during development.

## 7. Items Requiring Validation in Phase 1–2

- Exact ephemeral session-secret handshake between Vite dev server / production static server and `127.0.0.1` Express server.
- Optional OS-level secret storage vs. pure in-memory token entry on restart (MVP default: in-memory entry; optional git-ignored local config documented only if needed).
