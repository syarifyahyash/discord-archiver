import type { Request, Response } from 'express';
import type { ApiResponse, ApplicationInfo, HealthStatus } from '@discord-archiver/shared-types';
import type { ServerConfig } from '../config/env.js';

export function createSystemController(config: ServerConfig) {
  return {
    getHealth(_req: Request, res: Response): void {
      const payload: ApiResponse<HealthStatus> = {
        success: true,
        data: {
          status: 'ok',
          service: config.serviceName,
          version: config.appVersion,
          timestamp: new Date().toISOString(),
          uptimeSeconds: Math.floor(process.uptime()),
        },
      };
      res.status(200).json(payload);
    },

    getInfo(_req: Request, res: Response): void {
      const payload: ApiResponse<ApplicationInfo> = {
        success: true,
        data: {
          name: 'Discord Archive Explorer',
          version: config.appVersion,
          phase: 'Phase 3 — Channel Discovery & Extraction',
          mode: 'local-first',
          architecture: 'byob-local-backend',
          environment: config.nodeEnv,
        },
      };
      res.status(200).json(payload);
    },
  };
}
