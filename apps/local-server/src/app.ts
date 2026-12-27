import express, { type Express } from 'express';
import type { ServerConfig } from './config/env.js';
import {
  createHostValidator,
  createOriginAndCsrfValidator,
  securityHeaders,
} from './middleware/security.js';
import { createErrorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createSystemRouter } from './routes/system.routes.js';
import { createSessionRouter } from './routes/session.routes.js';
import { createDiscordRouter } from './routes/discord.routes.js';
import { createArchiveRouter } from './routes/archive.routes.js';
import { SessionStore } from './services/session.service.js';
import { DiscordBotService } from './services/discord.service.js';
import { ChannelDiscoveryService } from './services/channelDiscovery.service.js';
import { ArchiveStore } from './services/archiveStore.service.js';
import { ExtractionEngine } from './services/extraction.service.js';
import { ArchiveExportService } from './services/export.service.js';

export interface AppContext {
  app: Express;
  sessionStore: SessionStore;
  discordService: DiscordBotService;
  discoveryService: ChannelDiscoveryService;
  archiveStore: ArchiveStore;
  extractionEngine: ExtractionEngine;
  exportService: ArchiveExportService;
}

export function createAppContext(
  config: ServerConfig,
  overrides?: {
    sessionStore?: SessionStore;
    discordService?: DiscordBotService;
    archiveStore?: ArchiveStore;
    extractionEngine?: ExtractionEngine;
  }
): AppContext {
  const app = express();
  const sessionStore = overrides?.sessionStore ?? new SessionStore();
  const discordService = overrides?.discordService ?? new DiscordBotService();
  const discoveryService = new ChannelDiscoveryService(discordService);
  const archiveStore = overrides?.archiveStore ?? new ArchiveStore();
  const extractionEngine =
    overrides?.extractionEngine ??
    new ExtractionEngine(discordService, discoveryService, archiveStore);
  const exportService = new ArchiveExportService(archiveStore);

  app.disable('x-powered-by');
  app.use(securityHeaders);
  app.use(createHostValidator(config.allowedHosts));

  // Validate Origin/CSRF headers before parsing JSON bodies to avoid unnecessary work.
  app.use('/api', createOriginAndCsrfValidator(config));
  app.use(express.json({ limit: '1mb' }));

  app.use('/api', createSystemRouter(config));
  app.use('/api/session', createSessionRouter(config, sessionStore));
  app.use('/api/discord', createDiscordRouter(discordService, discoveryService, sessionStore));
  app.use(
    '/api/archive',
    createArchiveRouter(discordService, extractionEngine, archiveStore, sessionStore, exportService)
  );
  app.use('/api', notFoundHandler);

  app.use(notFoundHandler);
  app.use(createErrorHandler(config));

  return {
    app,
    sessionStore,
    discordService,
    discoveryService,
    archiveStore,
    extractionEngine,
    exportService,
  };
}

export function createApp(config: ServerConfig): Express {
  return createAppContext(config).app;
}
