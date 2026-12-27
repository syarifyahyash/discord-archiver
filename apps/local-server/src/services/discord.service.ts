import { Client, GatewayIntentBits } from 'discord.js';
import type {
  ApiError,
  DiscordBotInfo,
  DiscordConnectionState,
  DiscordGuildSummary,
  DiscordStatusResponse,
} from '@discord-archiver/shared-types';
import { AppError } from '../middleware/errorHandler.js';

const CONNECT_TIMEOUT_MS = 15_000;

export interface DiscordClientAdapter {
  connect(token: string): Promise<{
    bot: DiscordBotInfo;
    guildCount: number;
  }>;
  listGuilds(): Promise<DiscordGuildSummary[]>;
  destroy(): Promise<void>;
}

function sanitizeMessage(raw: string, token?: string): string {
  let clean = raw;
  if (token && token.length > 0) {
    clean = clean.split(token).join('[REDACTED]');
  }
  // Redact common Discord bot token shapes as defense in depth.
  clean = clean.replace(/[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{6}\.[A-Za-z0-9_-]{20,}/g, '[REDACTED]');
  return clean;
}

function mapConnectionError(err: unknown, token: string): ApiError {
  const rawMessage = err instanceof Error ? err.message : String(err);
  const safeMessage = sanitizeMessage(rawMessage, token);
  const errCode =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: unknown }).code)
      : '';

  if (
    errCode === 'TokenInvalid' ||
    /invalid token|an invalid token was provided|401/i.test(safeMessage)
  ) {
    return {
      code: 'INVALID_BOT_TOKEN',
      message: 'Invalid Discord Bot Token. Verify or reset it in the Discord Developer Portal.',
    };
  }

  if (
    errCode === 'DisallowedIntents' ||
    /used disallowed intents|4014/i.test(safeMessage)
  ) {
    return {
      code: 'DISALLOWED_INTENTS',
      message:
        'Message Content Intent is not enabled for this bot. Enable it under Bot > Privileged Gateway Intents in the Discord Developer Portal.',
    };
  }

  if (/timed out/i.test(safeMessage)) {
    return {
      code: 'DISCORD_CONNECT_TIMEOUT',
      message: 'Connection to Discord timed out. Check your network and try again.',
    };
  }

  return {
    code: 'DISCORD_CONNECT_FAILED',
    message: 'Failed to connect to Discord. Please verify the bot configuration and try again.',
  };
}

class DiscordJsClientAdapter implements DiscordClientAdapter {
  private client: Client | null = null;

  public async connect(token: string): Promise<{ bot: DiscordBotInfo; guildCount: number }> {
    const client = new Client({
      intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
      ],
    });
    this.client = client;

    try {
      const readyPromise = new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          reject(new Error('Discord client ready event timed out.'));
        }, CONNECT_TIMEOUT_MS);

        client.once('ready', () => {
          clearTimeout(timer);
          resolve();
        });

        client.once('error', (err) => {
          clearTimeout(timer);
          reject(err);
        });
      });

      await client.login(token);
      await readyPromise;

      const user = client.user;
      if (!user) {
        throw new Error('Discord client ready without user metadata.');
      }

      return {
        bot: {
          id: user.id,
          username: user.username,
          globalName: user.globalName ?? null,
          avatarUrl: user.displayAvatarURL({ size: 128 }) || null,
        },
        guildCount: client.guilds.cache.size,
      };
    } catch (err) {
      await this.destroy();
      throw err;
    }
  }

  public async listGuilds(): Promise<DiscordGuildSummary[]> {
    const client = this.client;
    if (!client || !client.isReady()) {
      throw new AppError(409, 'BOT_NOT_CONNECTED', 'Discord bot is not currently connected.');
    }

    const guilds: DiscordGuildSummary[] = [];
    for (const guild of client.guilds.cache.values()) {
      guilds.push({
        id: guild.id,
        name: guild.name,
        iconUrl: guild.iconURL({ size: 128 }) ?? null,
        memberCount: typeof guild.memberCount === 'number' ? guild.memberCount : null,
      });
    }

    guilds.sort((a, b) => a.name.localeCompare(b.name));
    return guilds;
  }

  public async destroy(): Promise<void> {
    const existing = this.client;
    this.client = null;
    if (existing) {
      existing.removeAllListeners();
      await existing.destroy();
    }
  }
}

export class DiscordBotService {
  private readonly createAdapter: () => DiscordClientAdapter;
  private activeAdapter: DiscordClientAdapter | null = null;
  private state: DiscordConnectionState = 'disconnected';
  private bot: DiscordBotInfo | null = null;
  private connectedAt: string | null = null;
  private guildCount = 0;
  private lastError: ApiError | null = null;

  constructor(createAdapter: () => DiscordClientAdapter = () => new DiscordJsClientAdapter()) {
    this.createAdapter = createAdapter;
  }

  public getStatus(): DiscordStatusResponse {
    return {
      state: this.state,
      bot: this.bot,
      connectedAt: this.connectedAt,
      guildCount: this.guildCount,
      lastError: this.lastError,
    };
  }

  public async connect(rawToken: unknown): Promise<DiscordStatusResponse> {
    if (typeof rawToken !== 'string') {
      throw new AppError(400, 'INVALID_TOKEN_FORMAT', 'Bot token must be a non-empty string.');
    }

    const token = rawToken.trim();
    if (!token) {
      throw new AppError(400, 'EMPTY_BOT_TOKEN', 'Bot token is required.');
    }

    if (this.state === 'connecting') {
      throw new AppError(
        409,
        'CONNECT_IN_PROGRESS',
        'A Discord connection attempt is already in progress.'
      );
    }

    // Tear down any prior connection before establishing a new one.
    await this.disconnect();

    this.state = 'connecting';
    this.lastError = null;
    const adapter = this.createAdapter();
    this.activeAdapter = adapter;

    try {
      const result = await adapter.connect(token);
      this.state = 'connected';
      this.bot = result.bot;
      this.guildCount = result.guildCount;
      this.connectedAt = new Date().toISOString();
      this.lastError = null;
      return this.getStatus();
    } catch (err) {
      // Ensure no dangling client remains after failure.
      await adapter.destroy().catch(() => {});
      this.activeAdapter = null;
      this.bot = null;
      this.connectedAt = null;
      this.guildCount = 0;
      const mapped = mapConnectionError(err, token);
      this.state = 'error';
      this.lastError = mapped;
      throw new AppError(400, mapped.code, mapped.message);
    }
  }

  public async listGuilds(): Promise<DiscordGuildSummary[]> {
    if (this.state !== 'connected' || !this.activeAdapter) {
      throw new AppError(409, 'BOT_NOT_CONNECTED', 'Connect a Discord bot before listing servers.');
    }

    const guilds = await this.activeAdapter.listGuilds();
    this.guildCount = guilds.length;
    return guilds;
  }

  public async disconnect(): Promise<DiscordStatusResponse> {
    const existing = this.activeAdapter;
    this.activeAdapter = null;
    this.bot = null;
    this.connectedAt = null;
    this.guildCount = 0;
    this.lastError = null;
    this.state = 'disconnected';

    if (existing) {
      await existing.destroy().catch(() => {});
    }

    return this.getStatus();
  }

  public async shutdown(): Promise<void> {
    await this.disconnect();
  }
}
