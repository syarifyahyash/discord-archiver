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

type ArchiveMessageOrder = 'asc' | 'desc';

function compareArchiveMessages(
  a: NormalizedMessage,
  b: NormalizedMessage,
  order: ArchiveMessageOrder
): number {
  const timestampOrder = Date.parse(a.timestamp) - Date.parse(b.timestamp);
  if (timestampOrder !== 0) return order === 'asc' ? timestampOrder : -timestampOrder;
  const idOrder = a.id.localeCompare(b.id);
  return order === 'asc' ? idOrder : -idOrder;
}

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
  channelCategories: Map<string, string | null>;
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

  public listSummariesForSession(ownerSessionId: string): ArchiveSummary[] {
    return Array.from(this.archives.values())
      .filter((archive) => archive.ownerSessionId === ownerSessionId)
      .map((archive) => this.getSummary(archive.archiveId))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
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
      channelCategories: new Map<string, string | null>(),
      channelCounts: new Map<string, number>(),
    });
    return archiveId;
  }

  public registerChannel(
    archiveId: string,
    channelId: string,
    channelName: string,
    categoryName: string | null = null
  ): void {
    const archive = this.archives.get(archiveId);
    if (!archive) return;
    archive.channelNames.set(channelId, channelName);
    archive.channelCategories.set(channelId, categoryName);
    if (!archive.channelCounts.has(channelId)) {
      archive.channelCounts.set(channelId, 0);
    }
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
        categoryName: archive.channelCategories.get(channelId) ?? null,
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
    options?: {
      channelId?: string;
      offset?: number;
      limit?: number;
      order?: 'asc' | 'desc';
      search?: string;
      authorId?: string;
      afterMs?: number;
      beforeMs?: number;
    }
  ): ArchiveMessagesPage {
    const archive = this.archives.get(archiveId);
    if (!archive) {
      throw new AppError(404, 'ARCHIVE_NOT_FOUND', 'Archive does not exist.');
    }

    const offset = Math.max(0, options?.offset ?? 0);
    const limit = Math.min(200, Math.max(1, options?.limit ?? 50));
    const search = options?.search?.trim().toLowerCase();
    const hasFilters =
      Boolean(options?.channelId) ||
      Boolean(search) ||
      Boolean(options?.authorId) ||
      options?.afterMs !== undefined ||
      options?.beforeMs !== undefined;
    const filtered = hasFilters
      ? archive.messages.filter((message) => {
          if (options?.channelId && message.channelId !== options.channelId) return false;
          if (search && !message.content.toLowerCase().includes(search)) return false;
          if (options?.authorId && message.author.id !== options.authorId) return false;
          const timestampMs = Date.parse(message.timestamp);
          if (options?.afterMs !== undefined && timestampMs < options.afterMs) return false;
          if (options?.beforeMs !== undefined && timestampMs > options.beforeMs) return false;
          return true;
        })
      : archive.messages;
    const order = options?.order ?? 'desc';
    const ordered = [...filtered].sort((a, b) => compareArchiveMessages(a, b, order));

    const slice = ordered.slice(offset, offset + limit);
    return {
      archiveId: archive.archiveId,
      guildId: archive.guildId,
      guildName: archive.guildName,
      totalCount: ordered.length,
      offset,
      limit,
      hasMore: offset + slice.length < ordered.length,
      messages: slice,
    };
  }

  public *iterateMessagesForExport(
    archiveId: string,
    channelId?: string,
    order: ArchiveMessageOrder = 'desc'
  ): IterableIterator<NormalizedMessage> {
    const archive = this.archives.get(archiveId);
    if (!archive) {
      throw new AppError(404, 'ARCHIVE_NOT_FOUND', 'Archive does not exist.');
    }
    if (channelId !== undefined && !archive.channelCounts.has(channelId)) {
      throw new AppError(404, 'CHANNEL_NOT_FOUND', 'Channel does not exist in this archive.');
    }

    // Export from a sorted copy so archive storage order is never mutated.
    const messages = archive.messages
      .filter((message) => channelId === undefined || message.channelId === channelId)
      .sort((a, b) => compareArchiveMessages(a, b, order));
    for (const message of messages) {
      yield message;
    }
  }

  public deleteArchive(archiveId: string): boolean {
    const archive = this.archives.get(archiveId);
    if (!archive) return false;
    archive.messages.length = 0;
    archive.messageIds.clear();
    archive.channelNames.clear();
    archive.channelCategories.clear();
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
