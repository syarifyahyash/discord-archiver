import type { NextFunction, Request, Response } from 'express';
import type { ApiResponse } from '@discord-archiver/shared-types';
import {
  CSRF_HEADER_NAME,
  parseCookieHeader,
  SESSION_COOKIE_NAME,
  type SessionRecord,
  type SessionStore,
} from '../services/session.service.js';

export interface SessionRequest extends Request {
  daeSession?: SessionRecord;
}

function sendAuthError(res: Response, status: number, code: string, message: string): void {
  const payload: ApiResponse<never> = {
    success: false,
    error: { code, message },
  };
  res.status(status).json(payload);
}

export function getSessionIdFromRequest(req: Request): string | undefined {
  const cookies = parseCookieHeader(req.headers.cookie);
  return cookies[SESSION_COOKIE_NAME];
}

export function createRequireSession(sessionStore: SessionStore) {
  return function requireSession(req: SessionRequest, res: Response, next: NextFunction): void {
    const sessionId = getSessionIdFromRequest(req);
    if (!sessionId) {
      sendAuthError(res, 401, 'SESSION_REQUIRED', 'A valid local session is required.');
      return;
    }

    const session = sessionStore.getValidSession(sessionId);
    if (!session) {
      sendAuthError(res, 401, 'SESSION_INVALID', 'Local session is invalid or expired.');
      return;
    }

    req.daeSession = session;
    next();
  };
}

export function createRequireCsrf(sessionStore: SessionStore) {
  return function requireCsrf(req: SessionRequest, res: Response, next: NextFunction): void {
    const sessionId = req.daeSession?.id ?? getSessionIdFromRequest(req);
    const csrfHeader = req.headers[CSRF_HEADER_NAME];
    const token = Array.isArray(csrfHeader) ? csrfHeader[0] : csrfHeader;

    if (!sessionStore.verifyCsrf(sessionId, token)) {
      sendAuthError(res, 403, 'INVALID_CSRF', 'Missing or invalid CSRF token.');
      return;
    }

    next();
  };
}
