import { randomUUID } from 'node:crypto';
import type {
  DiscordChannelSummary,
  ExtractionErrorItem,
  ExtractionJobProgress,
  NormalizedMessage,
  StartExtractionRequest,
} from '@discord-archiver/shared-types';
import { AppError } from '../middleware/errorHandler.js';
import {
  SNOWFLAKE_REGEX,
  type DiscordBotService,
  type RawDiscordMessage,
} from './discord.service.js';
import type { ChannelDiscoveryService } from './channelDiscovery.service.js';
import type { ArchiveStore } from './archiveStore.service.js';

const PAGE_LIMIT = 100;
const MAX_TRANSIENT_RETRIES = 2;
const DEFAULT_MAX_TERMINAL_JOBS = 100;

interface JobRuntime {
  progress: ExtractionJobProgress;
  abortController: AbortController;
  ownerSessionId: string;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('ABORTED'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('ABORTED'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function extractRetryAfterMs(err: unknown): number | null {
  if (!err || typeof err !== 'object') return null;
  const obj = err as Record<string, unknown>;
  const status = typeof obj.status === 'number' ? obj.status : undefined;
  const retryAfter =
    typeof obj.retryAfter === 'number'
      ? obj.retryAfter
      : typeof obj.retry_after === 'number'
        ? obj.retry_after * 1000
        : undefined;

  if (status === 429 || retryAfter !== undefined) {
    return Math.max(100, Math.min(60_000, retryAfter ?? 1_000));
  }
  return null;
}

function isNonRetryableDiscordError(err: unknown): { code: string; message: string } | null {
  if (err instanceof AppError) {
    if (err.code === 'BOT_NOT_CONNECTED' || err.statusCode === 403 || err.statusCode === 404) {
      return { code: err.code, message: err.message };
    }
  }
  if (err && typeof err === 'object') {
    const obj = err as { status?: unknown; code?: unknown };
    const status = typeof obj.status === 'number' ? obj.status : undefined;
    const rawCode = obj.code !== undefined ? String(obj.code) : '';
    if (status === 401 || status === 403 || rawCode === '50001' || rawCode === '50013') {
      return {
        code: 'CHANNEL_ACCESS_DENIED',
        message: 'Bot lacks permission to access this channel or read its history.',
      };
    }
    if (status === 404 || rawCode === '10003') {
      return {
        code: 'CHANNEL_NOT_FOUND',
        message: 'Channel or thread no longer exists.',
      };
    }
  }
  return null;
}

function normalizeMessage(
  raw: RawDiscordMessage,
  channel: DiscordChannelSummary
): NormalizedMessage {
  return {
    id: raw.id,
    channelId: channel.id,
    guildId: channel.guildId,
    threadId: channel.isThread ? channel.id : null,
    parentChannelId: channel.isThread ? channel.parentId : null,
    author: {
      id: raw.authorId,
      username: raw.authorUsername,
      displayName: raw.authorDisplayName,
      isBot: raw.authorIsBot,
    },
    content: raw.content,
    timestamp: raw.timestamp,
    editedTimestamp: raw.editedTimestamp,
    type: raw.type,
    reference: raw.reference,
    attachments: raw.attachments,
    embeds: raw.embeds,
    reactions: raw.reactions,
  };
}

function compareSnowflakesDesc(a: string, b: string): number {
  const bigA = BigInt(a);
  const bigB = BigInt(b);
  if (bigA > bigB) return -1;
  if (bigA < bigB) return 1;
  return 0;
}

export class ExtractionEngine {
  private readonly discordService: DiscordBotService;
  private readonly discoveryService: ChannelDiscoveryService;
  private readonly archiveStore: ArchiveStore;
  private readonly jobs = new Map<string, JobRuntime>();
  private readonly sleepFn: (ms: number, signal?: AbortSignal) => Promise<void>;

  constructor(
    discordService: DiscordBotService,
    discoveryService: ChannelDiscoveryService,
    archiveStore: ArchiveStore,
    options?: {
      sleepFn?: (ms: number, signal?: AbortSignal) => Promise<void>;
      maxTerminalJobs?: number;
    }
  ) {
    this.discordService = discordService;
    this.discoveryService = discoveryService;
    this.archiveStore = archiveStore;
    this.sleepFn = options?.sleepFn ?? sleep;
    this.maxTerminalJobs = Math.max(1, options?.maxTerminalJobs ?? DEFAULT_MAX_TERMINAL_JOBS);
  }

  private readonly maxTerminalJobs: number;

  public getJobStatus(jobId: string, ownerSessionId?: string): ExtractionJobProgress {
    const runtime = this.jobs.get(jobId);
    if (!runtime) {
      throw new AppError(404, 'JOB_NOT_FOUND', 'Extraction job not found.');
    }
    if (ownerSessionId !== undefined && runtime.ownerSessionId !== ownerSessionId) {
      throw new AppError(403, 'JOB_SESSION_FORBIDDEN', 'Extraction job belongs to a different local session.');
    }
    return {
      ...runtime.progress,
      errors: [...runtime.progress.errors],
    };
  }

  public async startExtraction(
    req: StartExtractionRequest,
    ownerSessionId: string
  ): Promise<ExtractionJobProgress> {
    if (!this.discordService.isConnected()) {
      throw new AppError(409, 'BOT_NOT_CONNECTED', 'Connect a Discord bot before extracting.');
    }

    if (!SNOWFLAKE_REGEX.test(req.guildId)) {
      throw new AppError(400, 'INVALID_GUILD_ID', 'Invalid Discord guild ID format.');
    }

    if (!Array.isArray(req.channelIds) || req.channelIds.length === 0) {
      throw new AppError(400, 'NO_CHANNELS_SELECTED', 'Select at least one channel to extract.');
    }

    for (const id of req.channelIds) {
      if (typeof id !== 'string' || !SNOWFLAKE_REGEX.test(id)) {
        throw new AppError(400, 'INVALID_CHANNEL_ID', 'One or more channel IDs are invalid.');
      }
    }

    if (req.mode === 'limit') {
      if (
        typeof req.limitPerChannel !== 'number' ||
        !Number.isInteger(req.limitPerChannel) ||
        req.limitPerChannel < 1
      ) {
        throw new AppError(
          400,
          'INVALID_LIMIT',
          'limitPerChannel must be a positive integer in limit mode.'
        );
      }
    }

    let afterMs: number | null = null;
    let beforeMs: number | null = null;
    if (req.mode === 'date_range') {
      if (req.afterDate) {
        afterMs = Date.parse(`${req.afterDate}T00:00:00.000Z`);
        if (Number.isNaN(afterMs)) {
          throw new AppError(400, 'INVALID_DATE_RANGE', 'afterDate is not a valid date.');
        }
      }
      if (req.beforeDate) {
        beforeMs = Date.parse(`${req.beforeDate}T23:59:59.999Z`);
        if (Number.isNaN(beforeMs)) {
          throw new AppError(400, 'INVALID_DATE_RANGE', 'beforeDate is not a valid date.');
        }
      }
      if (afterMs !== null && beforeMs !== null && afterMs > beforeMs) {
        throw new AppError(
          400,
          'INVALID_DATE_RANGE',
          'afterDate must be earlier than or equal to beforeDate.'
        );
      }
    }

    const guilds = await this.discordService.listGuilds();
    const guild = guilds.find((g) => g.id === req.guildId);
    if (!guild) {
      throw new AppError(404, 'GUILD_NOT_ACCESSIBLE', 'Guild is not accessible by the bot.');
    }

    const discovery = await this.discoveryService.discoverGuildChannels(req.guildId);
    const channelMap = new Map(discovery.channels.map((ch) => [ch.id, ch]));

    // Build deduplicated target list, optionally expanding accessible child threads.
    const targetIds = new Set<string>();
    const skippedTargets: DiscordChannelSummary[] = [];

    for (const id of req.channelIds) {
      const ch = channelMap.get(id);
      if (!ch) continue;
      if (ch.permissions.isAccessible && ch.permissions.supportsHistory) {
        targetIds.add(ch.id);
      } else {
        skippedTargets.push(ch);
      }

      if (req.includeThreads) {
        for (const candidate of discovery.channels) {
          if (candidate.isThread && candidate.parentId === ch.id) {
            if (candidate.permissions.isAccessible && candidate.permissions.supportsHistory) {
              targetIds.add(candidate.id);
            } else {
              skippedTargets.push(candidate);
            }
          }
        }
      }
    }

    const targets: DiscordChannelSummary[] = Array.from(targetIds)
      .map((id) => channelMap.get(id))
      .filter((ch): ch is DiscordChannelSummary => ch !== undefined);

    if (targets.length === 0 && skippedTargets.length === 0) {
      throw new AppError(
        400,
        'NO_VALID_CHANNELS',
        'None of the selected channel IDs belong to this guild.'
      );
    }

    const archiveId = this.archiveStore.createArchive(guild.id, guild.name, ownerSessionId);
    const jobId = randomUUID();
    const abortController = new AbortController();

    const errors: ExtractionErrorItem[] = skippedTargets.map((ch) => ({
      channelId: ch.id,
      channelName: ch.name,
      code: 'CHANNEL_SKIPPED',
      message: ch.permissions.reason ?? 'Channel is inaccessible or does not support history.',
    }));

    const progress: ExtractionJobProgress = {
      jobId,
      archiveId,
      guildId: guild.id,
      status: targets.length === 0 ? 'completed' : 'running',
      currentChannelId: null,
      currentChannelName: null,
      fetchedMessages: 0,
      completedChannels: 0,
      totalChannels: targets.length,
      skippedChannels: skippedTargets.length,
      errors,
      startedAt: new Date().toISOString(),
      finishedAt: targets.length === 0 ? new Date().toISOString() : null,
      rateLimitedUntil: null,
    };

    const runtime: JobRuntime = { progress, abortController, ownerSessionId };
    this.jobs.set(jobId, runtime);
    this.cleanupTerminalJobs();

    if (targets.length > 0) {
      void this.runJob(runtime, targets, {
        mode: req.mode,
        limitPerChannel: req.limitPerChannel,
        afterMs,
        beforeMs,
      });
    }

    return this.getJobStatus(jobId);
  }

  private cleanupTerminalJobs(): void {
    const terminal = Array.from(this.jobs.entries()).filter(
      ([, runtime]) =>
        runtime.progress.status === 'completed' ||
        runtime.progress.status === 'failed' ||
        runtime.progress.status === 'cancelled'
    );

    if (terminal.length <= this.maxTerminalJobs) return;

    terminal
      .sort(
        ([, a], [, b]) =>
          Date.parse(a.progress.finishedAt ?? a.progress.startedAt) -
          Date.parse(b.progress.finishedAt ?? b.progress.startedAt)
      )
      .slice(0, terminal.length - this.maxTerminalJobs)
      .forEach(([jobId]) => this.jobs.delete(jobId));
  }

  public cancelJob(jobId: string, ownerSessionId?: string): ExtractionJobProgress {
    const runtime = this.jobs.get(jobId);
    if (!runtime) {
      throw new AppError(404, 'JOB_NOT_FOUND', 'Extraction job not found.');
    }
    if (ownerSessionId !== undefined && runtime.ownerSessionId !== ownerSessionId) {
      throw new AppError(403, 'JOB_SESSION_FORBIDDEN', 'Extraction job belongs to a different local session.');
    }

    if (runtime.progress.status === 'running' || runtime.progress.status === 'queued') {
      runtime.abortController.abort();
      runtime.progress.status = 'cancelled';
      runtime.progress.finishedAt = new Date().toISOString();
      runtime.progress.currentChannelId = null;
      runtime.progress.currentChannelName = null;
      runtime.progress.rateLimitedUntil = null;
      this.cleanupTerminalJobs();
    }

    return this.getJobStatus(jobId, ownerSessionId);
  }

  public cancelAll(): void {
    for (const [jobId, runtime] of this.jobs.entries()) {
      if (runtime.progress.status === 'running' || runtime.progress.status === 'queued') {
        this.cancelJob(jobId);
      }
    }
  }

  private async fetchPageWithRetry(
    channelId: string,
    before: string | undefined,
    limit: number,
    runtime: JobRuntime
  ): Promise<RawDiscordMessage[]> {
    let attempt = 0;

    while (true) {
      if (runtime.abortController.signal.aborted) {
        throw new Error('ABORTED');
      }

      try {
        return await this.discordService.fetchMessagesPage(channelId, { before, limit });
      } catch (err) {
        if (runtime.abortController.signal.aborted) {
          throw new Error('ABORTED');
        }

        const nonRetryable = isNonRetryableDiscordError(err);
        if (nonRetryable) {
          throw new AppError(400, nonRetryable.code, nonRetryable.message);
        }

        const retryAfterMs = extractRetryAfterMs(err);
        if (retryAfterMs !== null && attempt < MAX_TRANSIENT_RETRIES + 2) {
          attempt += 1;
          runtime.progress.rateLimitedUntil = new Date(Date.now() + retryAfterMs).toISOString();
          await this.sleepFn(retryAfterMs, runtime.abortController.signal);
          runtime.progress.rateLimitedUntil = null;
          continue;
        }

        if (attempt < MAX_TRANSIENT_RETRIES) {
          attempt += 1;
          await this.sleepFn(250 * attempt, runtime.abortController.signal);
          continue;
        }

        throw err;
      }
    }
  }

  private async runJob(
    runtime: JobRuntime,
    targets: DiscordChannelSummary[],
    options: {
      mode: StartExtractionRequest['mode'];
      limitPerChannel?: number;
      afterMs: number | null;
      beforeMs: number | null;
    }
  ): Promise<void> {
    const { progress, abortController } = runtime;

    try {
      for (const channel of targets) {
        if (abortController.signal.aborted) break;

        if (!this.discordService.isConnected()) {
          progress.errors.push({
            channelId: channel.id,
            channelName: channel.name,
            code: 'BOT_NOT_CONNECTED',
            message: 'Discord bot disconnected during extraction.',
          });
          progress.status = 'failed';
          progress.finishedAt = new Date().toISOString();
          return;
        }

        progress.currentChannelId = channel.id;
        progress.currentChannelName = channel.name;
        this.archiveStore.registerChannel(
          progress.archiveId,
          channel.id,
          channel.name,
          channel.parentName
        );

        let beforeCursor: string | undefined;
        let channelCollected = 0;
        const seenChannelMsgIds = new Set<string>();

        try {
          while (!abortController.signal.aborted) {
            const remaining =
              options.mode === 'limit' && options.limitPerChannel !== undefined
                ? options.limitPerChannel - channelCollected
                : PAGE_LIMIT;
            if (remaining <= 0) break;

            const requestLimit = Math.min(PAGE_LIMIT, remaining);
            const rawBatch = await this.fetchPageWithRetry(
              channel.id,
              beforeCursor,
              requestLimit,
              runtime
            );

            if (rawBatch.length === 0) break;

            // Sort newest -> oldest deterministically before finding oldest cursor.
            const sorted = [...rawBatch].sort((a, b) => compareSnowflakesDesc(a.id, b.id));
            const oldestId = sorted[sorted.length - 1]!.id;

            // Guard against infinite pagination loops if cursor stops advancing.
            if (beforeCursor !== undefined && oldestId === beforeCursor) {
              break;
            }

            const toStore: NormalizedMessage[] = [];
            let reachedAfterBoundary = false;

            for (const raw of sorted) {
              if (seenChannelMsgIds.has(raw.id)) continue;
              seenChannelMsgIds.add(raw.id);

              const msgMs = Date.parse(raw.timestamp);
              if (options.beforeMs !== null && msgMs > options.beforeMs) {
                continue;
              }
              if (options.afterMs !== null && msgMs < options.afterMs) {
                reachedAfterBoundary = true;
                continue;
              }

              toStore.push(normalizeMessage(raw, channel));
            }

            if (toStore.length > 0) {
              const { added, limitReached } = this.archiveStore.addMessages(
                progress.archiveId,
                toStore
              );
              channelCollected += added;
              progress.fetchedMessages += added;
              if (limitReached) {
                progress.errors.push({
                  channelId: channel.id,
                  channelName: channel.name,
                  code: 'ARCHIVE_STORAGE_LIMIT',
                  message: 'Reached in-memory archive message limit; partial results preserved.',
                });
                break;
              }
            }

            if (reachedAfterBoundary) break;
            if (rawBatch.length < requestLimit) break;

            beforeCursor = oldestId;
          }

          progress.completedChannels += 1;
        } catch (err) {
          if (abortController.signal.aborted || (err instanceof Error && err.message === 'ABORTED')) {
            break;
          }
          const code = err instanceof AppError ? err.code : 'CHANNEL_EXTRACTION_FAILED';
          const message =
            err instanceof AppError
              ? err.message
              : 'Failed to extract messages from this channel; partial results preserved.';
          progress.errors.push({
            channelId: channel.id,
            channelName: channel.name,
            code,
            message,
          });
          progress.skippedChannels += 1;

          if (code === 'BOT_NOT_CONNECTED') {
            progress.status = 'failed';
            progress.finishedAt = new Date().toISOString();
            this.cleanupTerminalJobs();
            return;
          }
        }
      }

      if (abortController.signal.aborted) {
        progress.status = 'cancelled';
      } else if (progress.status === 'running') {
        progress.status = 'completed';
      }
      progress.currentChannelId = null;
      progress.currentChannelName = null;
      progress.rateLimitedUntil = null;
      progress.finishedAt = new Date().toISOString();
      this.cleanupTerminalJobs();
    } catch {
      progress.status = 'failed';
      progress.currentChannelId = null;
      progress.currentChannelName = null;
      progress.rateLimitedUntil = null;
      progress.finishedAt = new Date().toISOString();
      this.cleanupTerminalJobs();
    }
  }
}
