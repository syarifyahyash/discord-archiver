import type { NextFunction, Request, Response } from 'express';
import type {
  ApiResponse,
  ArchiveMessagesPage,
  ArchiveSummary,
  ExtractionJobProgress,
  StartExtractionRequest,
} from '@discord-archiver/shared-types';
import { AppError } from '../middleware/errorHandler.js';
import type { ArchiveStore } from '../services/archiveStore.service.js';
import type { ExtractionEngine } from '../services/extraction.service.js';
import {
  isClientDisconnectedError,
  type ArchiveExportFormat,
  type ArchiveExportService,
} from '../services/export.service.js';
import type { SessionRequest } from '../middleware/session.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_ARCHIVE_OFFSET = 1_000_000;
const SNOWFLAKE_QUERY_PATTERN = /^\d{17,20}$/;
const DATE_QUERY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function parsePaginationInteger(
  value: unknown,
  label: 'offset' | 'limit',
  defaultValue: number
): number {
  if (value === undefined) return defaultValue;
  if (typeof value !== 'string' || !/^\d+$/.test(value)) {
    throw new AppError(
      400,
      'INVALID_PAGINATION',
      `Invalid ${label}. Expected a non-negative integer.`
    );
  }

  const parsed = Number(value);
  const maximum = label === 'limit' ? 200 : MAX_ARCHIVE_OFFSET;
  const minimum = label === 'limit' ? 1 : 0;
  if (!Number.isSafeInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new AppError(
      400,
      'INVALID_PAGINATION',
      `Invalid ${label}. Expected a value between ${minimum} and ${maximum}.`
    );
  }
  return parsed;
}

function assertUuid(value: string | undefined, label: string): string {
  if (!value || !UUID_REGEX.test(value)) {
    throw new AppError(400, 'INVALID_ID', `Invalid ${label} format.`);
  }
  return value;
}

function assertExportFormat(value: string | undefined): ArchiveExportFormat {
  if (value === 'json' || value === 'csv' || value === 'html') return value;
  throw new AppError(400, 'INVALID_EXPORT_FORMAT', 'Unsupported archive export format.');
}

function parseQueryText(value: unknown, label: string, maxLength: number): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') {
    throw new AppError(400, 'INVALID_FILTER', `Invalid ${label}.`);
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    throw new AppError(400, 'INVALID_FILTER', `Invalid ${label}.`);
  }
  return trimmed || undefined;
}

function parseSnowflakeQuery(value: unknown, label: string): string | undefined {
  const parsed = parseQueryText(value, label, 20);
  if (parsed === undefined) return undefined;
  if (!SNOWFLAKE_QUERY_PATTERN.test(parsed)) {
    throw new AppError(400, 'INVALID_FILTER', `Invalid ${label}.`);
  }
  return parsed;
}

function parseDateQuery(value: unknown, label: 'after' | 'before'): number | undefined {
  const parsed = parseQueryText(value, label, 10);
  if (parsed === undefined) return undefined;
  if (!DATE_QUERY_PATTERN.test(parsed)) {
    throw new AppError(400, 'INVALID_FILTER', `Invalid ${label} date.`);
  }

  const suffix = label === 'after' ? 'T00:00:00.000Z' : 'T23:59:59.999Z';
  const date = new Date(`${parsed}${suffix}`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== parsed) {
    throw new AppError(400, 'INVALID_FILTER', `Invalid ${label} date.`);
  }
  return date.getTime();
}

function parseOrderQuery(value: unknown): 'asc' | 'desc' {
  if (value === undefined) return 'desc';
  if (value === 'asc' || value === 'desc') return value;
  throw new AppError(400, 'INVALID_FILTER', 'Invalid order.');
}

function assertArchiveOwnedBySession(
  archiveStore: ArchiveStore,
  archiveId: string,
  sessionId: string | undefined
): void {
  if (!sessionId || archiveStore.getArchiveOwnerSessionId(archiveId) !== sessionId) {
    throw new AppError(
      403,
      'ARCHIVE_SESSION_FORBIDDEN',
      'Archive belongs to a different local session.'
    );
  }
}

export function createArchiveController(
  extractionEngine: ExtractionEngine,
  archiveStore: ArchiveStore,
  exportService: ArchiveExportService
) {
  return {
    list(req: Request, res: Response, next: NextFunction): void {
      try {
        const sessionId = (req as SessionRequest).daeSession?.id;
        if (!sessionId) {
          throw new AppError(401, 'SESSION_REQUIRED', 'A valid local session is required.');
        }
        const payload: ApiResponse<ArchiveSummary[]> = {
          success: true,
          data: archiveStore.listSummariesForSession(sessionId),
        };
        res.status(200).json(payload);
      } catch (err) {
        next(err);
      }
    },

    async start(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const body = req.body as StartExtractionRequest;
        const sessionId = (req as SessionRequest).daeSession?.id;
        if (!sessionId) {
          throw new AppError(401, 'SESSION_REQUIRED', 'A valid local session is required.');
        }
        const progress = await extractionEngine.startExtraction(body, sessionId);
        const payload: ApiResponse<ExtractionJobProgress> = {
          success: true,
          data: progress,
        };
        res.status(202).json(payload);
      } catch (err) {
        next(err);
      }
    },

    cancel(req: Request, res: Response, next: NextFunction): void {
      try {
        const body = req.body as { jobId?: string } | undefined;
        const jobId = assertUuid(body?.jobId, 'jobId');
        const progress = extractionEngine.cancelJob(jobId, (req as SessionRequest).daeSession?.id);
        const payload: ApiResponse<ExtractionJobProgress> = {
          success: true,
          data: progress,
        };
        res.status(200).json(payload);
      } catch (err) {
        next(err);
      }
    },

    getJobStatus(req: Request, res: Response, next: NextFunction): void {
      try {
        const jobId = assertUuid(req.params.jobId, 'jobId');
        const progress = extractionEngine.getJobStatus(jobId, (req as SessionRequest).daeSession?.id);
        const payload: ApiResponse<ExtractionJobProgress> = {
          success: true,
          data: progress,
        };
        res.status(200).json(payload);
      } catch (err) {
        next(err);
      }
    },

    async getArchive(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const archiveId = assertUuid(req.params.archiveId, 'archiveId');
        assertArchiveOwnedBySession(
          archiveStore,
          archiveId,
          (req as SessionRequest).daeSession?.id
        );

        const offset = parsePaginationInteger(req.query.offset, 'offset', 0);
        const limit = parsePaginationInteger(req.query.limit, 'limit', 50);
        const channelId = parseSnowflakeQuery(req.query.channelId, 'channelId');
        const search = parseQueryText(req.query.search, 'search', 200);
        const authorId = parseSnowflakeQuery(req.query.authorId, 'authorId');
        const afterMs = parseDateQuery(req.query.after, 'after');
        const beforeMs = parseDateQuery(req.query.before, 'before');
        const order = parseOrderQuery(req.query.order);

        if ((search || authorId || afterMs !== undefined || beforeMs !== undefined) && !channelId) {
          throw new AppError(400, 'INVALID_FILTER', 'A channelId is required when filters are used.');
        }
        if (afterMs !== undefined && beforeMs !== undefined && afterMs > beforeMs) {
          throw new AppError(400, 'INVALID_DATE_RANGE', 'The after date must not be later than the before date.');
        }

        const page = archiveStore.getMessagesPage(archiveId, {
          channelId,
          offset,
          limit,
          order,
          search,
          authorId,
          afterMs,
          beforeMs,
        });
        const summary = archiveStore.getSummary(archiveId);

        const payload: ApiResponse<{ summary: ArchiveSummary; page: ArchiveMessagesPage }> = {
          success: true,
          data: { summary, page },
        };
        res.status(200).json(payload);
      } catch (err) {
        next(err);
      }
    },

    async exportArchive(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const archiveId = assertUuid(req.params.archiveId, 'archiveId');
        assertArchiveOwnedBySession(
          archiveStore,
          archiveId,
          (req as SessionRequest).daeSession?.id
        );
        const format = assertExportFormat(req.params.format);
        const channelId = parseSnowflakeQuery(req.query.channelId, 'channelId');
        const order = parseOrderQuery(req.query.order);
        if (
          channelId !== undefined &&
          !archiveStore.getSummary(archiveId).channels.some((channel) => channel.channelId === channelId)
        ) {
          throw new AppError(404, 'CHANNEL_NOT_FOUND', 'Channel does not exist in this archive.');
        }
        await exportService.writeExport(format, archiveId, channelId, req, res, order);
      } catch (err) {
        if (isClientDisconnectedError(err) || req.aborted || req.destroyed || res.destroyed) return;
        if (res.headersSent) {
          console.error(
            '[local-server] Archive export failed after response started:',
            err instanceof Error ? err.message : err
          );
          if (!res.destroyed) {
            res.destroy(err instanceof Error ? err : undefined);
          }
          return;
        }
        next(err);
      }
    },

    async deleteArchive(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const archiveId = assertUuid(req.params.archiveId, 'archiveId');
        assertArchiveOwnedBySession(
          archiveStore,
          archiveId,
          (req as SessionRequest).daeSession?.id
        );

        archiveStore.deleteArchive(archiveId);
        const payload: ApiResponse<{ deleted: true; archiveId: string }> = {
          success: true,
          data: { deleted: true, archiveId },
        };
        res.status(200).json(payload);
      } catch (err) {
        next(err);
      }
    },
  };
}
