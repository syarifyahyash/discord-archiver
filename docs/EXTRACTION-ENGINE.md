# Extraction Engine Specification — Discord Archive Explorer

> **Status:** Technical specification established during Phase 0 Revision. Implementation begins in Phase 3.

## 1. Scope & API Basis

The Extraction Engine runs inside `apps/local-server` using **Discord.js** (backed by Discord's HTTP REST API) to archive message history from channels the user's bot is authorized to read.

Primary official references:
- [Get Channel Messages](https://discord.com/developers/docs/resources/message#get-channel-messages)
- [Rate Limits](https://discord.com/developers/docs/topics/rate-limits)
- [Threads & Archived Threads](https://discord.com/developers/docs/topics/threads)

## 2. MVP vs. Advanced Features

| Capability | MVP (Phase 3) | Post-MVP / Future |
|---|---|---|
| Single & multi-channel text/announcement extraction | Yes | — |
| Backward pagination (`before`, `limit=100`) | Yes | Incremental sync (`after`) |
| Active & public archived thread extraction | Yes (read-only) | Private archived threads (optional perm) |
| Forum channel posts (`GUILD_FORUM` public threads) | Yes (basic post listing + messages) | Full tag/filter metadata UI |
| Rate-limit handling (`Retry-After` / Discord.js REST) | Yes | Adaptive concurrency tuning |
| Progress tracking, pause/cancel | Yes | Full persistent checkpointing |
| In-memory resume cursor (retry failed/cancelled job) | Yes | Disk-backed resumable jobs |
| Attachment metadata storage | Yes | Optional user-triggered attachment download |
| In-memory archive storage | Yes | Optional SQLite / local encrypted store |

## 3. Message Pagination Algorithm

Discord's `GET /channels/{channel.id}/messages` endpoint:
- Accepts `before`, `after`, or `around` (**mutually exclusive** — pass only one per request).
- Accepts `limit` between `1` and `100` (default `50`). Always request `limit=100` to minimize API calls.
- Returns messages ordered **newest to oldest**.

```mermaid
flowchart TD
  Start["Start channel extraction\n(cursor = optional before ID)"] --> Fetch["GET /channels/{id}/messages\n?limit=100(&before=cursor)"]
  Fetch --> CheckCancel{"Cancelled?"}
  CheckCancel -- Yes --> SaveCursor["Record last cursor\nSet state = cancelled"]
  CheckCancel -- No --> CheckEmpty{"Batch empty?"}
  CheckEmpty -- Yes --> Done["Channel complete"]
  CheckEmpty -- No --> Normalize["Normalize & deduplicate by message ID"]
  Normalize --> DateCheck{"Reached minDate boundary?"}
  DateCheck -- Yes --> Done
  DateCheck -- No --> Next["cursor = oldest message ID in batch\nUpdate progress event"]
  Next --> CheckLess{"Batch < 100?"}
  CheckLess -- Yes --> Done
  CheckLess -- No --> Fetch
```

### Edge Cases
- **Mutually exclusive params:** Never combine `before` and `after`.
- **Empty channels or missing `READ_MESSAGE_HISTORY`:** Discord returns an empty array (`[]`) rather than always throwing `403` when `READ_MESSAGE_HISTORY` is missing — validate channel permissions beforehand via bot member permissions so the UI explains *why* 0 messages were returned.
- **Deduplication:** Maintain a `Set<string>` of seen Snowflake IDs per channel to prevent duplicates on retry/resume.

## 4. Multi-Channel Extraction

- Users select one or more channels (or an entire guild's accessible channels) to archive.
- Process channels sequentially by default in MVP to stay well within Discord's global rate limit (50 req/sec) and avoid memory spikes.
- Track per-channel status: `pending`, `in_progress`, `completed`, `skipped`, `failed`, `cancelled`.
- A failure in one channel (e.g., `403 Missing Access` or deleted channel `404`) must log a sanitized warning and continue with the remaining channels.

## 5. Normalized Data Model

Preserve raw identifiers and ISO 8601 UTC timestamps without fabricating missing fields.

- **Message:** `id`, `channelId`, `guildId`, `threadId?`, `author` (`id`, `username`, `globalName?`, `avatarUrl?`, `isBot`), `content`, `timestamp` (UTC ISO 8601), `editedTimestamp?`, `type`, `attachments[]`, `referencedMessageId?`, `isPinned`.
- **Author information:** Captured from the message's `author` object at extraction time. Note that display names/avatars reflect the current/snapshot value returned by Discord REST; historical nickname/avatar changes are not provided.
- **Timestamps:** Store exact ISO 8601 UTC strings from Discord (`timestamp`, optional `edited_timestamp`). Format to local timezone only in the UI/export layer via `date-fns`.
- **Attachment metadata:** Store `id`, `filename`, `contentType?`, `size`, `url`, `proxyUrl`, `width?`, `height?`, `ephemeral?`. Note: Discord CDN URLs include signed expiration parameters (`ex`, `is`, `hm`) and may expire over time. Do **not** download attachment binaries automatically during MVP.

## 6. Threads & Forum Channels

Discord separates threads across four distinct access states that must be handled separately:

1. **Active public threads:** Retrieved via `GET /guilds/{guild.id}/threads/active` (Discord.js `guild.channels.fetchActiveThreads()`); readable if the bot can view the parent channel and read history.
2. **Active private threads:** Returned by the same guild active threads endpoint **only** if the bot is explicitly a member of the private thread (or holds optional `MANAGE_THREADS`).
3. **Archived public threads (`GUILD_TEXT`, `GUILD_ANNOUNCEMENT`):** Discord.js v14's `fetchArchived({ type: 'public', fetchAll: true })` follows the supported archived-thread pagination until `has_more` is exhausted. Requires `READ_MESSAGE_HISTORY`.
4. **Archived private threads:** Require `READ_MESSAGE_HISTORY` **and** `MANAGE_THREADS` (via `GET /channels/{channel.id}/threads/archived/private`) or explicit membership/joined endpoints. Not requested under default least privilege; the implementation fetches only the supported joined/private results without `MANAGE_THREADS` and skips inaccessible results gracefully.
5. **Forum channels (`GUILD_FORUM` / `GUILD_MEDIA`):** Every forum post is a public thread under the forum parent channel. Fetch active + public archived threads under the forum channel, then paginate messages inside each post thread.

## 7. Rate-Limit Handling

Per [Discord Rate Limits documentation](https://discord.com/developers/docs/topics/rate-limits):
- **Primary strategy:** Rely on Discord.js's built-in REST queue, which tracks `X-RateLimit-Bucket`, `X-RateLimit-Remaining`, and `X-RateLimit-Reset-After` headers automatically.
- **429 responses:** Honor `Retry-After` / `retry_after` strictly; pause globally when `X-RateLimit-Scope: global` or `"global": true`.
- **Invalid request protection:** Never retry `401 Unauthorized` or `403 Forbidden` in a loop. Discord can temporarily IP-ban clients that send 10,000 invalid requests (401/403/429) in 10 minutes.
- **Backoff for transient 5xx/network errors:** Exponential backoff with jitter (e.g., max 3 retries before marking channel `failed`).

## 8. Progress Tracking, Cancellation & Resume

- **Progress payload (pushed via SSE or polled cleanly):** job ID, overall status, current channel ID/name, completed/total channels, fetched message count, elapsed time, rate-limit pause indicator, and per-channel error list.
- **Cancellation:** Use `AbortController` per active job so the user can stop extraction immediately between requests without terminating the local server.
- **Resume strategy (MVP):** Keep the last processed `oldestMessageId` cursor and seen-ID set for each incomplete channel in the backend's in-memory job state. Re-starting the same job resumes from `before = oldestMessageId` without re-fetching completed pages. (Full crash-resilient disk checkpoints are post-MVP.)

## 9. Memory Management for Large Archives

Because MVP uses temporary **in-memory storage** (no database):
- Do **not** hardcode an unverified maximum message capacity without real benchmarking. Practical limits depend on available RAM, message size, and attachment metadata density.
- Provide a configurable soft warning threshold (to be calibrated through benchmarking in Phase 3/6) to alert users when memory usage grows large.
- Store lean normalized message objects (omit unused raw Discord payload fields such as large raw component trees or redundant guild member arrays).
- Provide an explicit **Clear Archive** action in both backend and frontend to drop references.
- For exports, stream or chunk serialization where possible in Phase 5 rather than duplicating the full dataset multiple times simultaneously.

## 10. Known Discord API Limitations

1. **Deleted messages** cannot be recovered via API.
2. **Inaccessible channels** (missing `VIEW_CHANNEL` or `READ_MESSAGE_HISTORY`) cannot be extracted.
3. **Private threads** require the bot to be a member or have optional `MANAGE_THREADS`.
4. **Edit history** is not returned by standard REST message endpoints (only the latest content and `edited_timestamp`).
5. **Attachment URLs** are signed CDN links that expire over time and are not guaranteed to remain valid indefinitely.
6. **Message content fields** (`content`, `embeds`, `attachments`, `components`, `poll`) will be empty without the `MESSAGE_CONTENT` privileged intent enabled in the Developer Portal.
