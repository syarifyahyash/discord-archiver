import { Router } from 'express';
import type { ServerConfig } from '../config/env.js';
import { createSystemController } from '../controllers/system.controller.js';

export function createSystemRouter(config: ServerConfig): Router {
  const router = Router();
  const controller = createSystemController(config);

  router.get('/health', controller.getHealth);
  router.get('/info', controller.getInfo);

  return router;
}
