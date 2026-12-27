import { randomUUID } from 'node:crypto';
import type {
  ArchiveChannelStats,
  ArchiveMessagesPage,
  ArchiveSummary,
  NormalizedMessage,
} from '@discord-archiver/shared-types';
import { AppError } from '../middleware/errorHandler.js';

const DEFAULT_MAX_ARCHIVES = 20;
const DEFAULT_MAX_MESSAGES_PER_ARCHIVE = 100_000;

interface StoredArchive {
  archiveId: string;
  ownerSessionId: string;
  guildId: string;
  guildName: string;
  createdAt: string;
  updatedAt: string;
  messages: NormalizedMessage[];
  messageIds: Set<string>;
  channelNames: Map<string, string>;
  channelCounts: Map<string, number>;
}

export class ArchiveStore {
  private readonly archives = new Map<string, StoredArchive>();
  private readonly maxArchives: number;
  private readonly maxMessagesPerArchive: number;

  constructor(options?: { maxArchives?: number; maxMessagesPerArchive?: number }) {
    this.maxArchives = options?.maxArchives ?? DEFAULT_MAX_ARCHIVES;
    this.maxMessagesPerArchive = options?.maxMessagesPerArchive ?? DEFAULT_MAX_MESSAGES_PER_ARCHIVE;
  }

  public get archiveCount(): number {
    return this.archives.size;
  }

  public createArchive(guildId: string, guildName: string, ownerSessionId: string): string {
    if (this.archives.size >= this.maxArchives) {
      const oldestId = this.archives.keys().next().value;
      if (oldestId !== undefined) {
        this.archives.delete(oldestId);
      }
    }

    const archiveId = randomUUID();
    const now = new Date().toISOString();
    this.archives.set(archiveId, {
      archiveId,
      ownerSessionId,
      guildId,
      guildName,
      createdAt: now,
      updatedAt: now,
      messages: [],
      messageIds: new Set<string>(),
      channelNames: new Map<string, string>(),
      channelCounts: new Map<string, number>(),
    });
    return archiveId;
  }

  public registerChannel(archiveId: string, channelId: string, channelName: string): void {
    const archive = this.archives.get(archiveId);
    if (!archive) return;
    archive.channelNames.set(channelId, channelName);
  }

  /**
   * Appends messages while preventing duplicates by message ID and enforcing the
   * configured per-archive memory cap. Returns how many messages were stored and
   * whether the cap was reached.
   */
  public addMessages(
    archiveId: string,
    incoming: NormalizedMessage[]
  ): { added: number; limitReached: boolean } {
    const archive = this.archives.get(archiveId);
    if (!archive) {
      throw new AppError(404, 'ARCHIVE_NOT_FOUND', 'Archive does not exist.');
    }

    let added = 0;
    let limitReached = false;

    for (const msg of incoming) {
      if (archive.messages.length >= this.maxMessagesPerArchive) {
        limitReached = true;
        break;
      }
      if (archive.messageIds.has(msg.id)) {
        continue;
      }
      archive.messageIds.add(msg.id);
      archive.messages.push(msg);
      archive.channelCounts.set(msg.channelId, (archive.channelCounts.get(msg.channelId) ?? 0) + 1);
      added += 1;
    }

    if (added > 0) {
      archive.updatedAt = new Date().toISOString();
    }

    return { added, limitReached };
  }

  public hasArchive(archiveId: string): boolean {
    return this.archives.has(archiveId);
  }

  public getArchiveGuildId(archiveId: string): string {
    const archive = this.archives.get(archiveId);
    if (!archive) {
      throw new AppError(404, 'ARCHIVE_NOT_FOUND', 'Archive does not exist.');
    }
    return archive.guildId;
  }

  public getArchiveOwnerSessionId(archiveId: string): string {
    const archive = this.archives.get(archiveId);
    if (!archive) {
      throw new AppError(404, 'ARCHIVE_NOT_FOUND', 'Archive does not exist.');
    }
    return archive.ownerSessionId;
  }

  public getSummary(archiveId: string): ArchiveSummary {
    const archive = this.archives.get(archiveId);
    if (!archive) {
      throw new AppError(404, 'ARCHIVE_NOT_FOUND', 'Archive does not exist.');
    }

    const channels: ArchiveChannelStats[] = [];
    for (const [channelId, count] of archive.channelCounts.entries()) {
      channels.push({
        channelId,
        channelName: archive.channelNames.get(channelId) ?? channelId,
        messageCount: count,
      });
    }

    return {
      archiveId: archive.archiveId,
      guildId: archive.guildId,
      guildName: archive.guildName,
      createdAt: archive.createdAt,
      updatedAt: archive.updatedAt,
      messageCount: archive.messages.length,
      channelCount: channels.length,
      channels,
    };
  }

  public getMessagesPage(
    archiveId: string,
    options?: { channelId?: string; offset?: number; limit?: number }
  ): ArchiveMessagesPage {
    const archive = this.archives.get(archiveId);
    if (!archive) {
      throw new AppError(404, 'ARCHIVE_NOT_FOUND', 'Archive does not exist.');
    }

    const offset = Math.max(0, options?.offset ?? 0);
    const limit = Math.min(200, Math.max(1, options?.limit ?? 50));
    const filtered = options?.channelId
      ? archive.messages.filter((m) => m.channelId === options.channelId)
      : archive.messages;

    const slice = filtered.slice(offset, offset + limit);
    return {
      archiveId: archive.archiveId,
      guildId: archive.guildId,
      guildName: archive.guildName,
      totalCount: filtered.length,
      offset,
      limit,
      hasMore: offset + slice.length < filtered.length,
      messages: slice,
    };
  }

  public deleteArchive(archiveId: string): boolean {
    const archive = this.archives.get(archiveId);
    if (!archive) return false;
    archive.messages.length = 0;
    archive.messageIds.clear();
    archive.channelNames.clear();
    archive.channelCounts.clear();
    return this.archives.delete(archiveId);
  }

  public clearAll(): void {
    for (const archive of this.archives.values()) {
      archive.messages.length = 0;
      archive.messageIds.clear();
    }
    this.archives.clear();
  }
}
