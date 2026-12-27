import type { NextFunction, Request, Response } from 'express';
import type { ApiResponse } from '@discord-archiver/shared-types';
import type { ServerConfig } from '../config/env.js';

import { CSRF_HEADER_NAME } from '../services/session.service.js';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const CUSTOM_CLIENT_HEADER = 'x-dae-client';

function sendForbidden(res: Response, code: string, message: string): void {
  const payload: ApiResponse<never> = {
    success: false,
    error: { code, message },
  };
  res.status(403).json(payload);
}

const HOST_HEADER_PATTERN = /^([a-z0-9.-]+)(?::(\d{1,5}))?$/i;

/**
 * Strictly extracts hostname from an HTTP Host header (hostname or hostname:port only).
 * Rejects userinfo (@), paths (/), whitespace, and out-of-range ports.
 */
function parseHostname(hostHeader: string): string | null {
  const trimmed = hostHeader.trim();
  const match = HOST_HEADER_PATTERN.exec(trimmed);
  if (!match) return null;

  const hostname = match[1]?.toLowerCase();
  const portRaw = match[2];
  if (!hostname) return null;

  if (portRaw !== undefined) {
    const port = Number.parseInt(portRaw, 10);
    if (Number.isNaN(port) || port < 1 || port > 65535) {
      return null;
    }
  }

  return hostname;
}

/**
 * Basic defense-in-depth security headers for the local API server.
 */
export function securityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'no-store');
  res.removeHeader('X-Powered-By');
  next();
}

/**
 * Protects against DNS rebinding by rejecting requests with unexpected Host headers.
 */
export function createHostValidator(allowedHosts: string[]) {
  const allowSet = new Set(allowedHosts.map((h) => h.toLowerCase()));

  return function validateHost(req: Request, res: Response, next: NextFunction): void {
    const hostHeader = req.headers.host;
    if (!hostHeader) {
      sendForbidden(res, 'MISSING_HOST', 'Missing Host header.');
      return;
    }

    const hostname = parseHostname(hostHeader);
    if (!hostname || !allowSet.has(hostname)) {
      sendForbidden(res, 'INVALID_HOST', 'Request Host header is not permitted.');
      return;
    }

    next();
  };
}

/**
 * Validates Origin header against the explicit allowlist (no wildcard CORS) and
 * applies lightweight CSRF checks for mutating requests.
 */
export function createOriginAndCsrfValidator(config: ServerConfig) {
  const allowedOriginSet = new Set(config.allowedOrigins.map((origin) => origin.toLowerCase()));

  return function validateOriginAndCsrf(req: Request, res: Response, next: NextFunction): void {
    const originHeader = req.headers.origin;
    const isMutating = MUTATING_METHODS.has(req.method.toUpperCase());

    if (originHeader) {
      const normalizedOrigin = originHeader.toLowerCase();
      if (!allowedOriginSet.has(normalizedOrigin)) {
        sendForbidden(res, 'INVALID_ORIGIN', 'Request Origin is not permitted.');
        return;
      }

      // Echo explicit allowed origin only when matched (never wildcard).
      res.setHeader('Access-Control-Allow-Origin', originHeader);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        `Content-Type, ${CUSTOM_CLIENT_HEADER}, ${CSRF_HEADER_NAME}`
      );
    }

    if (req.method.toUpperCase() === 'OPTIONS') {
      res.status(204).end();
      return;
    }

    if (isMutating) {
      // Static custom header triggers CORS preflight against simple form CSRF.
      // Actual CSRF protection for state-changing endpoints is enforced by requireCsrf
      // using the session-bound cryptographically random x-csrf-token header.
      if (!req.headers[CUSTOM_CLIENT_HEADER]) {
        sendForbidden(
          res,
          'MISSING_CLIENT_HEADER',
          `Mutating requests must include the ${CUSTOM_CLIENT_HEADER} header.`
        );
        return;
      }

      const rawContentType = req.headers['content-type'] ?? '';
      const mediaType = rawContentType.split(';')[0]?.trim().toLowerCase() ?? '';
      const contentLength = req.headers['content-length'];
      const hasBody =
        (contentLength !== undefined && Number.parseInt(contentLength, 10) > 0) ||
        req.headers['transfer-encoding'] !== undefined;
      if (hasBody && mediaType !== 'application/json') {
        const payload: ApiResponse<never> = {
          success: false,
          error: {
            code: 'INVALID_CONTENT_TYPE',
            message: 'Mutating requests must use application/json content type.',
          },
        };
        res.status(415).json(payload);
        return;
      }
    }

    next();
  };
}
