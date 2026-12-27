import {
  ChannelType,
  Client,
  GatewayIntentBits,
  PermissionFlagsBits,
  type AnyThreadChannel,
  type GuildBasedChannel,
  type Message,
} from 'discord.js';
import type {
  ApiError,
  DiscordBotInfo,
  DiscordConnectionState,
  DiscordGuildSummary,
  DiscordStatusResponse,
  MessageAttachment,
  MessageEmbedSummary,
  MessageReactionSummary,
  MessageReferenceInfo,
} from '@discord-archiver/shared-types';
import { AppError } from '../middleware/errorHandler.js';

const CONNECT_TIMEOUT_MS = 15_000;
export const SNOWFLAKE_REGEX = /^\d{17,20}$/;

export interface RawChannelDescriptor {
  id: string;
  guildId: string;
  name: string;
  rawType: number;
  parentId: string | null;
  parentName: string | null;
  position: number | null;
  isThread: boolean;
  isPrivateThread: boolean;
  isArchived: boolean;
  canViewChannel: boolean;
  canReadHistory: boolean;
  canConnectVoice: boolean;
  isThreadMember: boolean;
}

export interface RawDiscordMessage {
  id: string;
  channelId: string;
  guildId: string;
  authorId: string;
  authorUsername: string;
  authorDisplayName: string | null;
  authorIsBot: boolean;
  content: string;
  timestamp: string;
  editedTimestamp: string | null;
  type: number;
  reference: MessageReferenceInfo | null;
  attachments: MessageAttachment[];
  embeds: MessageEmbedSummary[];
  reactions: MessageReactionSummary[];
}

export interface DiscordClientAdapter {
  connect(token: string): Promise<{
    bot: DiscordBotInfo;
    guildCount: number;
  }>;
  listGuilds(): Promise<DiscordGuildSummary[]>;
  listGuildChannels(guildId: string): Promise<RawChannelDescriptor[]>;
  fetchMessagesPage(
    channelId: string,
    options: { before?: string; limit: number }
  ): Promise<RawDiscordMessage[]>;
  destroy(): Promise<void>;
}

export async function fetchArchivedThreads(
  threadManager: {
    fetchArchived(options?: {
      type?: 'public' | 'private';
      fetchAll?: boolean;
      limit?: number;
    }): Promise<{ threads: { values(): Iterable<AnyThreadChannel> } }>;
  },
  type: 'public' | 'private',
  fetchAll: boolean
): Promise<AnyThreadChannel[]> {
  const fetched = await threadManager.fetchArchived({
    type,
    fetchAll,
    ...(fetchAll ? {} : { limit: 100 }),
  });
  return Array.from(fetched.threads.values());
}

function sanitizeMessage(raw: string, token?: string): string {
  let clean = raw;
  if (token && token.length > 0) {
    clean = clean.split(token).join('[REDACTED]');
  }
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

function mapDiscordMessage(msg: Message, fallbackChannelId: string): RawDiscordMessage {
  const attachments: MessageAttachment[] = Array.from(msg.attachments.values()).map((att) => ({
    id: att.id,
    filename: att.name ?? 'attachment',
    contentType: att.contentType ?? null,
    size: att.size,
    url: att.url,
    proxyUrl: att.proxyURL ?? null,
  }));

  const embeds: MessageEmbedSummary[] = msg.embeds.map((embed) => ({
    title: embed.title ?? null,
    description: embed.description ?? null,
    url: embed.url ?? null,
  }));

  const reactions: MessageReactionSummary[] = Array.from(msg.reactions.cache.values()).map(
    (reaction) => ({
      emoji: reaction.emoji.name ?? reaction.emoji.id ?? 'unknown',
      count: reaction.count,
    })
  );

  const reference: MessageReferenceInfo | null = msg.reference
    ? {
        messageId: msg.reference.messageId ?? null,
        channelId: msg.reference.channelId ?? null,
        guildId: msg.reference.guildId ?? null,
      }
    : null;

  return {
    id: msg.id,
    channelId: msg.channelId ?? fallbackChannelId,
    guildId: msg.guildId ?? '',
    authorId: msg.author.id,
    authorUsername: msg.author.username,
    authorDisplayName: msg.member?.displayName ?? msg.author.globalName ?? null,
    authorIsBot: msg.author.bot,
    content: msg.content ?? '',
    timestamp: msg.createdAt.toISOString(),
    editedTimestamp: msg.editedAt ? msg.editedAt.toISOString() : null,
    type: msg.type,
    reference,
    attachments,
    embeds,
    reactions,
  };
}

class DiscordJsClientAdapter implements DiscordClientAdapter {
  private client: Client | null = null;

  public async connect(token: string): Promise<{ bot: DiscordBotInfo; guildCount: number }> {
    // Phase 3 requires Guilds (structure/permissions), GuildMessages (message events/metadata),
    // and MessageContent (privileged intent for text/embeds/attachments).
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

  public async listGuildChannels(guildId: string): Promise<RawChannelDescriptor[]> {
    const client = this.client;
    if (!client || !client.isReady()) {
      throw new AppError(409, 'BOT_NOT_CONNECTED', 'Discord bot is not currently connected.');
    }

    const guild = client.guilds.cache.get(guildId);
    if (!guild) {
      throw new AppError(404, 'GUILD_NOT_ACCESSIBLE', 'Guild is not accessible by the connected bot.');
    }

    const me = guild.members.me ?? (await guild.members.fetchMe());
    const fetchedChannels = await guild.channels.fetch();
    const byId = new Map<string, GuildBasedChannel>();
    const descriptors = new Map<string, RawChannelDescriptor>();

    for (const ch of fetchedChannels.values()) {
      if (ch) byId.set(ch.id, ch);
    }

    const toDescriptor = (ch: GuildBasedChannel | AnyThreadChannel): RawChannelDescriptor => {
      const perms = ch.permissionsFor(me);
      const isThread = ch.isThread();
      const parentChannel = ch.parentId ? byId.get(ch.parentId) : undefined;
      const isPrivateThread = ch.type === ChannelType.PrivateThread;
      const hasManageThreads = perms?.has(PermissionFlagsBits.ManageThreads) ?? false;
      const isJoined = isThread ? Boolean(ch.joined) : false;

      return {
        id: ch.id,
        guildId: guild.id,
        name: ch.name,
        rawType: ch.type,
        parentId: ch.parentId ?? null,
        parentName: parentChannel?.name ?? ch.parent?.name ?? null,
        position: 'position' in ch && typeof ch.position === 'number' ? ch.position : null,
        isThread,
        isPrivateThread,
        isArchived: isThread ? Boolean(ch.archived) : false,
        canViewChannel: perms?.has(PermissionFlagsBits.ViewChannel) ?? false,
        canReadHistory: perms?.has(PermissionFlagsBits.ReadMessageHistory) ?? false,
        canConnectVoice: perms?.has(PermissionFlagsBits.Connect) ?? false,
        isThreadMember: isJoined || hasManageThreads,
      };
    };

    for (const ch of byId.values()) {
      descriptors.set(ch.id, toDescriptor(ch));
    }

    // Active threads in guild
    try {
      const active = await guild.channels.fetchActiveThreads();
      for (const thread of active.threads.values()) {
        descriptors.set(thread.id, toDescriptor(thread));
      }
    } catch {
      // Ignore if guild-level active thread fetch fails; parent channels remain listed.
    }

    // Archived public threads (requires READ_MESSAGE_HISTORY) and joined private archived threads
    for (const ch of byId.values()) {
      if (!('threads' in ch)) continue;
      const perms = ch.permissionsFor(me);
      const canRead =
        (perms?.has(PermissionFlagsBits.ViewChannel) ?? false) &&
        (perms?.has(PermissionFlagsBits.ReadMessageHistory) ?? false);
      if (!canRead) continue;

      try {
        // discord.js v14 supports fetchAll for archived thread pagination. Discord may
        // still reject this for inaccessible channels; that case is handled below.
        const publicArchived = await fetchArchivedThreads(ch.threads, 'public', true);
        for (const thread of publicArchived) {
          descriptors.set(thread.id, toDescriptor(thread));
        }
      } catch {
        // Channel may not support archived threads or lack access; continue.
      }

      if (ch.type === ChannelType.GuildText || ch.type === ChannelType.GuildAnnouncement) {
        try {
          // Without MANAGE_THREADS, Discord only allows fetching joined private archived threads.
          const hasManageThreads = perms?.has(PermissionFlagsBits.ManageThreads) ?? false;
          const privateArchived = await fetchArchivedThreads(
            ch.threads,
            'private',
            hasManageThreads
          );
          for (const thread of privateArchived) {
            descriptors.set(thread.id, toDescriptor(thread));
          }
        } catch {
          // Expected 403 when bot lacks MANAGE_THREADS and cannot list non-joined private threads.
        }
      }
    }

    return Array.from(descriptors.values());
  }

  public async fetchMessagesPage(
    channelId: string,
    options: { before?: string; limit: number }
  ): Promise<RawDiscordMessage[]> {
    const client = this.client;
    if (!client || !client.isReady()) {
      throw new AppError(409, 'BOT_NOT_CONNECTED', 'Discord bot is not currently connected.');
    }

    const channel = await client.channels.fetch(channelId);
    if (!channel || !channel.isTextBased()) {
      throw new AppError(404, 'CHANNEL_NOT_TEXT', 'Target channel is missing or not text-based.');
    }

    const fetched = await channel.messages.fetch({
      limit: Math.min(100, Math.max(1, options.limit)),
      before: options.before,
    });

    return Array.from(fetched.values()).map((msg) => mapDiscordMessage(msg, channelId));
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

  public isConnected(): boolean {
    return this.state === 'connected' && this.activeAdapter !== null;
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

  public async listGuildChannels(guildId: string): Promise<RawChannelDescriptor[]> {
    if (this.state !== 'connected' || !this.activeAdapter) {
      throw new AppError(409, 'BOT_NOT_CONNECTED', 'Connect a Discord bot before listing channels.');
    }
    if (!SNOWFLAKE_REGEX.test(guildId)) {
      throw new AppError(400, 'INVALID_GUILD_ID', 'Invalid Discord guild ID format.');
    }
    return this.activeAdapter.listGuildChannels(guildId);
  }

  public async fetchMessagesPage(
    channelId: string,
    options: { before?: string; limit: number }
  ): Promise<RawDiscordMessage[]> {
    if (this.state !== 'connected' || !this.activeAdapter) {
      throw new AppError(409, 'BOT_NOT_CONNECTED', 'Discord bot is disconnected.');
    }
    return this.activeAdapter.fetchMessagesPage(channelId, options);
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
