import express, { type Express } from 'express';
import type { ServerConfig } from './config/env.js';
import {
  createHostValidator,
  createOriginAndCsrfValidator,
  securityHeaders,
} from './middleware/security.js';
import { createErrorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createSystemRouter } from './routes/system.routes.js';

export function createApp(config: ServerConfig): Express {
  const app = express();

  app.disable('x-powered-by');
  app.use(securityHeaders);
  app.use(createHostValidator(config.allowedHosts));
  app.use(express.json({ limit: '1mb' }));

  app.use('/api', createOriginAndCsrfValidator(config));
  app.use('/api', createSystemRouter(config));
  app.use('/api', notFoundHandler);

  app.use(notFoundHandler);
  app.use(createErrorHandler(config));

  return app;
}
