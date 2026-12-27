import { Router } from 'express';
import type { ServerConfig } from '../config/env.js';
import type { SessionStore } from '../services/session.service.js';
import { createSessionController } from '../controllers/session.controller.js';

export function createSessionRouter(config: ServerConfig, sessionStore: SessionStore): Router {
  const router = Router();
  const controller = createSessionController(config, sessionStore);

  router.get('/bootstrap', controller.bootstrap);

  return router;
}
