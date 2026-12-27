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
import type { SessionRequest } from '../middleware/session.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertUuid(value: string | undefined, label: string): string {
  if (!value || !UUID_REGEX.test(value)) {
    throw new AppError(400, 'INVALID_ID', `Invalid ${label} format.`);
  }
  return value;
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
  archiveStore: ArchiveStore
) {
  return {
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

        const offsetRaw = typeof req.query.offset === 'string' ? Number.parseInt(req.query.offset, 10) : 0;
        const limitRaw = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 50;
        const channelId = typeof req.query.channelId === 'string' ? req.query.channelId : undefined;

        const page = archiveStore.getMessagesPage(archiveId, {
          channelId,
          offset: Number.isNaN(offsetRaw) ? 0 : offsetRaw,
          limit: Number.isNaN(limitRaw) ? 50 : limitRaw,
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
