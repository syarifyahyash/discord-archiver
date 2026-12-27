import { ChannelType } from 'discord.js';
import type {
  ChannelPermissionStatus,
  DiscordChannelKind,
  DiscordChannelSummary,
  DiscordChannelsResponse,
} from '@discord-archiver/shared-types';
import { AppError } from '../middleware/errorHandler.js';
import {
  SNOWFLAKE_REGEX,
  type DiscordBotService,
  type RawChannelDescriptor,
} from './discord.service.js';

function classifyChannelType(raw: RawChannelDescriptor): DiscordChannelKind {
  switch (raw.rawType) {
    case ChannelType.GuildText:
      return 'text';
    case ChannelType.GuildAnnouncement:
      return 'announcement';
    case ChannelType.GuildForum:
    case ChannelType.GuildMedia:
      return 'forum';
    case ChannelType.GuildVoice:
    case ChannelType.GuildStageVoice:
      return 'voice';
    case ChannelType.GuildCategory:
      return 'category';
    case ChannelType.AnnouncementThread:
    case ChannelType.PublicThread:
      return raw.isArchived ? 'archived_public_thread' : 'public_thread';
    case ChannelType.PrivateThread:
      return raw.isArchived ? 'archived_private_thread' : 'private_thread';
    default:
      return 'other';
  }
}

function evaluatePermissions(
  raw: RawChannelDescriptor,
  kind: DiscordChannelKind
): ChannelPermissionStatus {
  const { canViewChannel, canReadHistory } = raw;

  if (kind === 'category') {
    return {
      canViewChannel,
      canReadHistory,
      isAccessible: false,
      supportsHistory: false,
      reason: 'Category containers do not hold messages.',
    };
  }

  if (kind === 'forum') {
    return {
      canViewChannel,
      canReadHistory,
      isAccessible: canViewChannel && canReadHistory,
      supportsHistory: false,
      reason: canViewChannel && canReadHistory
        ? 'Forum container; extract individual forum post threads instead.'
        : 'Bot lacks View Channel or Read Message History for this forum.',
    };
  }

  if (kind === 'voice') {
    return {
      canViewChannel,
      canReadHistory,
      isAccessible: false,
      supportsHistory: false,
      reason: 'Voice channels do not support message history extraction.',
    };
  }

  if (kind === 'other') {
    return {
      canViewChannel,
      canReadHistory,
      isAccessible: false,
      supportsHistory: false,
      reason: 'Channel type does not support text message history.',
    };
  }

  if (!canViewChannel) {
    return {
      canViewChannel,
      canReadHistory,
      isAccessible: false,
      supportsHistory: false,
      reason: 'Missing VIEW_CHANNEL permission.',
    };
  }

  if (!canReadHistory) {
    return {
      canViewChannel,
      canReadHistory,
      isAccessible: false,
      supportsHistory: false,
      reason: 'Missing READ_MESSAGE_HISTORY permission.',
    };
  }

  if (
    (kind === 'private_thread' || kind === 'archived_private_thread') &&
    !raw.isThreadMember
  ) {
    return {
      canViewChannel,
      canReadHistory,
      isAccessible: false,
      supportsHistory: false,
      reason:
        'Private thread is inaccessible: bot must be a member (or have optional MANAGE_THREADS, not requested by default).',
    };
  }

  return {
    canViewChannel: true,
    canReadHistory: true,
    isAccessible: true,
    supportsHistory: true,
    reason: null,
  };
}

export class ChannelDiscoveryService {
  private readonly discordService: DiscordBotService;

  constructor(discordService: DiscordBotService) {
    this.discordService = discordService;
  }

  public async discoverGuildChannels(guildId: string): Promise<DiscordChannelsResponse> {
    if (!SNOWFLAKE_REGEX.test(guildId)) {
      throw new AppError(400, 'INVALID_GUILD_ID', 'Invalid Discord guild ID format.');
    }

    const guilds = await this.discordService.listGuilds();
    const guildExists = guilds.some((g) => g.id === guildId);
    if (!guildExists) {
      throw new AppError(
        404,
        'GUILD_NOT_ACCESSIBLE',
        'Guild is not accessible by the connected bot.'
      );
    }

    const rawChannels = await this.discordService.listGuildChannels(guildId);
    const channels: DiscordChannelSummary[] = rawChannels.map((raw) => {
      const kind = classifyChannelType(raw);
      const permissions = evaluatePermissions(raw, kind);

      return {
        id: raw.id,
        guildId: raw.guildId,
        name: raw.name,
        type: kind,
        rawType: raw.rawType,
        parentId: raw.parentId,
        parentName: raw.parentName,
        position: raw.position,
        isThread: raw.isThread,
        isArchived: raw.isArchived,
        permissions,
      };
    });

    channels.sort((a, b) => {
      const posA = a.position ?? Number.MAX_SAFE_INTEGER;
      const posB = b.position ?? Number.MAX_SAFE_INTEGER;
      if (posA !== posB) return posA - posB;
      return a.name.localeCompare(b.name);
    });

    const accessibleCount = channels.filter(
      (c) => c.permissions.isAccessible && c.permissions.supportsHistory
    ).length;

    return {
      guildId,
      channels,
      accessibleCount,
      inaccessibleCount: channels.length - accessibleCount,
      fetchedAt: new Date().toISOString(),
    };
  }
}
