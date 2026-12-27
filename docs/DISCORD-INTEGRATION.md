# Discord Integration & BYOB Guide — Discord Archive Explorer

> **Status:** Integration specification and user setup guide established during Phase 0 Revision. Implementation begins in Phase 2.

## 1. What is BYOB (Bring Your Own Bot)?

Discord Archive Explorer does **not** ship a shared bot token or ask for your personal Discord account password/user token. Instead, each user creates their own private Discord Bot in the **Discord Developer Portal** and supplies its Bot Token to their own local backend (`127.0.0.1`).

Benefits:
- Full compliance with Discord Terms of Service (no self-bots or user tokens).
- Complete privacy: your token and archived messages stay on your computer.
- You control which servers the bot can join and can revoke the token anytime.

## 2. Beginner Setup Guide (Discord Developer Portal)

1. **Create an Application**
   - Go to [Discord Developer Portal — Applications](https://discord.com/developers/applications) and sign in.
   - Click **New Application**, name it (e.g., `My Archive Bot`), accept the terms, and click **Create**.
2. **Configure the Bot**
   - Open the **Bot** tab in the left sidebar.
   - (Optional) Turn off **Public Bot** if you only want to invite it to your own servers.
3. **Enable Message Content Intent (Required)**
   - Under **Privileged Gateway Intents**, enable **Message Content Intent**.
   - Click **Save Changes**.
   - *Why?* Without this intent, Discord leaves `content`, `embeds`, `attachments`, and `components` empty for most messages.
   - *Exceptions (narrow scope):* Even without `MESSAGE_CONTENT`, Discord still populates content for messages sent **by the bot itself**, messages that **directly @mention the bot**, and **direct messages (DMs)** sent to the bot. These exceptions do **not** provide access to general historical server conversations from other members, so `MESSAGE_CONTENT` remains required for archiving.
   - *Threshold note (verified from Discord docs):* Discord uses a unique-user threshold (replacing the legacy 100-guild rule). Bots visible to **fewer than 10,000 unique users** can toggle `MESSAGE_CONTENT` freely; bots at 10,000+ users require verification and review.
4. **Copy the Bot Token**
   - In the **Bot** tab, click **Reset Token** (or **Copy** if visible) and save it somewhere private temporarily.
   - **Never** share this token, post it publicly, or commit it to Git.
5. **Generate the Invite URL (Least Privilege)**
   - Open **OAuth2 → URL Generator**.
   - Under **Scopes**, select `bot`.
   - Under **Bot Permissions**, select **only**:
     - `View Channels` (`1024`)
     - `Read Message History` (`65536`)
   - Resulting minimum permission integer: **`66560`** (`0x10400`).
   - Open the generated URL in your browser and invite the bot to the server(s) you are authorized to archive.
6. **Connect in Discord Archive Explorer (Phase 2+)**
   - Launch the local app, paste the Bot Token into the local setup form (sent directly to `127.0.0.1`), and verify the connection status.

## 3. REST API vs. Gateway Responsibilities

| Aspect | Discord REST API | Discord Gateway (WebSocket) |
|---|---|---|
| Primary use | Fetch historical messages (`GET /channels/{id}/messages`), list archived threads | Bot login (`IDENTIFY`), intent validation, guild/channel cache initialization |
| Historical messages | Yes (up to 100/request with `before`/`after`/`around`) | No (real-time events only) |
| Live updates | No | Yes (`MESSAGE_CREATE`, `MESSAGE_UPDATE`, `MESSAGE_DELETE`) |
| Key requirement | `VIEW_CHANNEL` + `READ_MESSAGE_HISTORY` | `MESSAGE_CONTENT` privileged intent bit (`1 << 15`) |

## 4. Bot Connection Lifecycle (Local Backend)

```mermaid
stateDiagram-v2
  [*] --> Disconnected
  Disconnected --> Connecting : User supplies token
  Connecting --> Connected : Ready event + intents valid
  Connecting --> Error : Invalid token (401) / Disallowed Intent (4014)
  Connected --> Extracting : Job started
  Extracting --> Connected : Job finished / cancelled
  Connected --> Disconnected : User disconnects / clears token
  Error --> Disconnected : User resets token
```

- **Required Discord.js Gateway Intents (minimal set):**
  - `GatewayIntentBits.Guilds` (discover guilds, channels, active threads)
  - `GatewayIntentBits.GuildMessages` (message metadata access)
  - `GatewayIntentBits.MessageContent` (privileged; required to read message text and attachments)
- Do **not** request unrelated privileged intents (`GuildMembers`, `GuildPresences`) unless a future feature explicitly justifies them.

## 5. Discovery Flow

1. **Guild Discovery:** Read `client.guilds.cache` (populated after `ready`) returning guild `id`, `name`, `iconUrl?`, and approximate member count if available.
2. **Channel Discovery:** Fetch guild channels and filter to supported readable types:
   - `GUILD_TEXT` (`0`)
   - `GUILD_ANNOUNCEMENT` (`5`)
   - `GUILD_FORUM` (`15`) / `GUILD_MEDIA` (`16`)
   - Threads: `ANNOUNCEMENT_THREAD` (`10`), `PUBLIC_THREAD` (`11`), `PRIVATE_THREAD` (`12`)
   - *Note:* `GUILD_VOICE` (`2`) text chats require `CONNECT` in addition to `VIEW_CHANNEL` and `READ_MESSAGE_HISTORY` — mark as inaccessible if `CONNECT` is missing.
3. **Permission Check:** For each channel, compute the bot's effective permissions (`permissionsFor(botMember)`) and flag whether `VIEW_CHANNEL` and `READ_MESSAGE_HISTORY` are granted before starting extraction.
4. **Thread Discovery:** Fetch active threads (`guild.channels.fetchActiveThreads()`) and public archived threads per supported parent channel.

## 6. Error Handling Matrix

| Condition / Code | Meaning | Backend Action | User Message |
|---|---|---|---|
| `401 Unauthorized` / `TokenInvalid` | Wrong or revoked bot token | Stop, do not retry | "Invalid Bot Token. Reset it in Discord Developer Portal." |
| Close code `4014` | Disallowed intent (`MESSAGE_CONTENT` not enabled) | Disconnect cleanly | "Enable Message Content Intent in the Bot tab of Discord Developer Portal." |
| `403 Forbidden` (50001 / 50013) | Missing Access / Missing Permissions | Skip channel, continue job | "Bot lacks View Channel or Read Message History in this channel." |
| `404 Not Found` | Channel or thread deleted | Skip channel, continue job | "Channel no longer exists." |
| `429 Too Many Requests` | Rate limit reached | Pause per `Retry-After` / global flag | "Paused temporarily due to Discord rate limit." |
| `5xx` / transient network | Discord or network outage | Bounded exponential backoff (max 3 retries) | "Temporary connection issue; retrying..." |

## 7. Official References

- [Discord Developer Documentation](https://discord.com/developers/docs)
- [Message Resource](https://discord.com/developers/docs/resources/message)
- [Rate Limits](https://discord.com/developers/docs/topics/rate-limits)
- [Gateway & Privileged Intents](https://discord.com/developers/docs/topics/gateway)
- [Permissions](https://discord.com/developers/docs/topics/permissions)
- [OAuth2 & Bot Invites](https://discord.com/developers/docs/topics/oauth2)
- [Threads](https://discord.com/developers/docs/topics/threads)
