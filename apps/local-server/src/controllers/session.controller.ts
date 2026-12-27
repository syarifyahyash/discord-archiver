import type { Request, Response } from 'express';
import type { ApiResponse, SessionBootstrap } from '@discord-archiver/shared-types';
import type { ServerConfig } from '../config/env.js';
import {
  formatSessionCookie,
  type SessionStore,
} from '../services/session.service.js';
import { getSessionIdFromRequest } from '../middleware/session.js';

export function createSessionController(config: ServerConfig, sessionStore: SessionStore) {
  return {
    bootstrap(req: Request, res: Response): void {
      const existingId = getSessionIdFromRequest(req);
      let session = sessionStore.getValidSession(existingId);

      if (!session) {
        session = sessionStore.createSession();
        res.setHeader(
          'Set-Cookie',
          formatSessionCookie(session.id, {
            maxAgeSeconds: sessionStore.maxAgeSeconds,
            secure: config.cookieSecure,
          })
        );
      }

      const payload: ApiResponse<SessionBootstrap> = {
        success: true,
        data: {
          csrfToken: session.csrfToken,
          expiresAt: new Date(session.expiresAt).toISOString(),
        },
      };
      res.status(200).json(payload);
    },
  };
}
