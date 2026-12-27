import type { NextFunction, Request, Response } from 'express';
import type { ApiResponse } from '@discord-archiver/shared-types';
import type { ServerConfig } from '../config/env.js';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function notFoundHandler(req: Request, res: Response): void {
  const payload: ApiResponse<never> = {
    success: false,
    error: {
      code: 'NOT_FOUND',
      message: `Route not found: ${req.method} ${req.path}`,
    },
  };
  res.status(404).json(payload);
}

export function createErrorHandler(config: ServerConfig) {
  return function errorHandler(
    err: unknown,
    _req: Request,
    res: Response,
    _next: NextFunction
  ): void {
    if (res.headersSent || res.destroyed) {
      if (config.nodeEnv !== 'test') {
        console.error(
          '[local-server] Error after response started:',
          err instanceof Error ? err.message : err
        );
      }
      if (!res.destroyed) {
        res.destroy(err instanceof Error ? err : undefined);
      }
      return;
    }

    if (err instanceof AppError) {
      const payload: ApiResponse<never> = {
        success: false,
        error: {
          code: err.code,
          message: err.message,
        },
      };
      res.status(err.statusCode).json(payload);
      return;
    }

    // Handle malformed JSON payloads from express.json()
    if (
      err instanceof SyntaxError &&
      'status' in err &&
      (err as { status?: number }).status === 400
    ) {
      const payload: ApiResponse<never> = {
        success: false,
        error: {
          code: 'INVALID_JSON',
          message: 'Request body contains invalid JSON.',
        },
      };
      res.status(400).json(payload);
      return;
    }

    const message =
      config.nodeEnv === 'production'
        ? 'An internal server error occurred.'
        : err instanceof Error
          ? err.message
          : 'An unexpected error occurred.';

    if (config.nodeEnv !== 'test') {
      console.error('[local-server] Unhandled error:', err instanceof Error ? err.message : err);
    }

    const payload: ApiResponse<never> = {
      success: false,
      error: {
        code: 'INTERNAL_ERROR',
        message,
      },
    };
    res.status(500).json(payload);
  };
}
