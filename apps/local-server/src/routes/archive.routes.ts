import { Router } from 'express';
import type { DiscordBotService } from '../services/discord.service.js';
import type { ArchiveStore } from '../services/archiveStore.service.js';
import type { ExtractionEngine } from '../services/extraction.service.js';
import type { SessionStore } from '../services/session.service.js';
import { createRequireCsrf, createRequireSession } from '../middleware/session.js';
import { createArchiveController } from '../controllers/archive.controller.js';

export function createArchiveRouter(
  discordService: DiscordBotService,
  extractionEngine: ExtractionEngine,
  archiveStore: ArchiveStore,
  sessionStore: SessionStore
): Router {
  const router = Router();
  const controller = createArchiveController(extractionEngine, archiveStore);
  const requireSession = createRequireSession(sessionStore);
  const requireCsrf = createRequireCsrf(sessionStore);

  router.get('/', requireSession, controller.list);
  router.post('/start', requireSession, requireCsrf, controller.start);
  router.post('/cancel', requireSession, requireCsrf, controller.cancel);
  router.get('/status/:jobId', requireSession, controller.getJobStatus);
  router.get('/:archiveId', requireSession, controller.getArchive);
  router.delete('/:archiveId', requireSession, requireCsrf, controller.deleteArchive);

  return router;
}
