import type { NextFunction, Request, Response } from 'express';
import type { ApiResponse } from '@discord-archiver/shared-types';
import type { ServerConfig } from '../config/env.js';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const CUSTOM_CSRF_HEADER = 'x-dae-client';

function sendForbidden(res: Response, code: string, message: string): void {
  const payload: ApiResponse<never> = {
    success: false,
    error: { code, message },
  };
  res.status(403).json(payload);
}

/**
 * Extracts hostname (without port) from an HTTP Host header value.
 */
function parseHostname(hostHeader: string): string | null {
  try {
    const url = new URL(`http://${hostHeader}`);
    return url.hostname.toLowerCase();
  } catch {
    return null;
  }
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
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', `Content-Type, ${CUSTOM_CSRF_HEADER}`);
    }

    if (req.method.toUpperCase() === 'OPTIONS') {
      res.status(204).end();
      return;
    }

    if (isMutating) {
      // Block simple form/cross-origin requests by requiring an explicit custom header.
      if (!req.headers[CUSTOM_CSRF_HEADER]) {
        sendForbidden(
          res,
          'MISSING_CLIENT_HEADER',
          `Mutating requests must include the ${CUSTOM_CSRF_HEADER} header.`
        );
        return;
      }

      const contentType = req.headers['content-type'] ?? '';
      if (req.headers['content-length'] !== '0' && !contentType.includes('application/json')) {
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
