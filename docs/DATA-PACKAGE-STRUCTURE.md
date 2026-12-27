# Discord Data Package Structure

Reference documentation gathered during Phase 0 from Discord's official documentation and publicly documented archive formats.

Official guide: https://support.discord.com/hc/en-us/articles/360004027692-Requesting-a-Copy-of-your-Data

## 1. Typical ZIP Layout

```text
package.zip
├── account/
│   └── user.json               # Account owner profile metadata (optional)
├── activity/                   # Analytics/telemetry logs (not used for chat history)
├── messages/
│   ├── index.json              # Map of channel_id -> readable name (or null)
│   ├── c<channel_id>/          # Modern exports prefix folder with "c"
│   │   ├── channel.json        # Channel metadata
│   │   └── messages.json       # Modern format (legacy exports use messages.csv)
│   └── <channel_id>/           # Older exports omit the "c" prefix
│       ├── channel.json
│       └── messages.csv
└── servers/
    ├── index.json              # Map of guild_id -> server name (optional)
    └── <guild_id>/
        └── guild.json          # Optional guild metadata
```

> **Note:** Parsers must tolerate optional missing directories/files, varying top-level wrapper folders (if a user re-compressed the package), and both `c<id>` and `<id>` subfolder naming.

## 2. Relevant Files & Formats

### `messages/index.json`

A dictionary mapping channel Snowflake ID strings to readable labels (or `null` when unavailable):

```json
{
  "123456789012345678": "general",
  "987654321098765432": "Direct Message with username"
}
```

### `messages/c<channel_id>/channel.json`

Describes the channel container. Fields vary across export generations:

```json
{
  "id": "123456789012345678",
  "type": 0,
  "name": "general",
  "guild": {
    "id": "998877665544332211",
    "name": "Example Server"
  }
}
```

Direct messages / Group DMs may include `recipients`:

```json
{
  "id": "987654321098765432",
  "type": 1,
  "recipients": ["876543210987654321"]
}
```

Known `type` variations:
- Numeric: `0` (Guild Text), `1` (DM), `2` (Guild Voice), `3` (Group DM), `10`/`11`/`12` (Threads), etc.
- String: `"GUILD_TEXT"`, `"DM"`, `"GROUP_DM"`, etc.

### `messages/c<channel_id>/messages.json` (Modern Exports)

JSON array of messages sent by the account owner:

```json
[
  {
    "ID": "104928347592837456",
    "Timestamp": "2024-05-14 15:30:00",
    "Contents": "Hello, world!",
    "Attachments": "https://cdn.discordapp.com/attachments/..."
  }
]
```

Notes:
- Keys are commonly PascalCase (`ID`, `Timestamp`, `Contents`, `Attachments`), though defensive lowercase lookup (`id`, `timestamp`, `contents`, `attachments`) is recommended.
- `Timestamp` may be ISO 8601 (`2024-05-14T15:30:00.000000`) or space-separated (`2024-05-14 15:30:00`).
- `Attachments` is typically a space- or newline-separated string of URLs (or empty string), and occasionally an array in third-party/variant fixtures.

### `messages/c<channel_id>/messages.csv` (Legacy Exports)

```csv
ID,Timestamp,Contents,Attachments
1234567890123456,"2023-05-14 14:32:10","Hello, is anyone around?",
9876543210987654,"2023-05-14 14:33:05","Check out this screenshot",https://cdn.discordapp.com/attachments/...
```

Requires RFC 4180 CSV parsing to correctly handle quoted fields, escaped quotes (`""`), commas, and embedded newlines in message contents.

### `servers/index.json` (Optional)

Maps guild Snowflake ID strings to server names:

```json
{
  "998877665544332211": "Example Server"
}
```

### `account/user.json` (Optional)

Contains the package owner's own user profile (e.g., `id`, `username`, `global_name`, `discriminator`). Used only for labeling the owner's sent messages when present.

## 3. Known Data Limitations

1. **Sender-only history:** A Discord Data Package only contains messages **sent by the account owner**. Messages from other users in DMs or servers are NOT included.
2. **Incomplete server metadata:** Servers or channels deleted/left before export may have missing names, `null` entries in `index.json`, or missing `guild` objects in `channel.json`.
3. **Expired attachment URLs:** Discord CDN links in `Attachments` are often signed URLs that expire over time (returning 403/404 when opened later).
4. **No rich message metadata:** Replies, reactions, embeds, edited timestamps, and attachments' binary files are generally absent from the standard `messages.json`/`messages.csv` rows.
5. **No real private fixtures:** Automated tests must use synthetic fixture archives created specifically for testing.
