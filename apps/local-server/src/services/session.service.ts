import { randomBytes, timingSafeEqual } from 'node:crypto';

export const SESSION_COOKIE_NAME = 'dae_session';
export const CSRF_HEADER_NAME = 'x-csrf-token';
const DEFAULT_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
const DEFAULT_MAX_SESSIONS = 1_000;

export interface SessionRecord {
  id: string;
  csrfToken: string;
  createdAt: number;
  expiresAt: number;
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export class SessionStore {
  private readonly sessions = new Map<string, SessionRecord>();
  private readonly ttlMs: number;
  private readonly maxSessions: number;
  private readonly now: () => number;

  constructor(options?: { ttlMs?: number; maxSessions?: number; now?: () => number }) {
    this.ttlMs = options?.ttlMs ?? DEFAULT_TTL_MS;
    this.maxSessions = options?.maxSessions ?? DEFAULT_MAX_SESSIONS;
    this.now = options?.now ?? (() => Date.now());
  }

  public get size(): number {
    return this.sessions.size;
  }

  public get maxAgeSeconds(): number {
    return Math.max(1, Math.floor(this.ttlMs / 1000));
  }

  public createSession(): SessionRecord {
    this.cleanupExpired();

    // Bound in-memory session growth by evicting the oldest session if at capacity.
    while (this.sessions.size >= this.maxSessions) {
      const oldestKey = this.sessions.keys().next().value;
      if (oldestKey === undefined) break;
      this.sessions.delete(oldestKey);
    }

    const createdAt = this.now();
    const record: SessionRecord = {
      id: randomBytes(32).toString('base64url'),
      csrfToken: randomBytes(32).toString('base64url'),
      createdAt,
      expiresAt: createdAt + this.ttlMs,
    };
    this.sessions.set(record.id, record);
    return record;
  }

  public getValidSession(sessionId: string | undefined): SessionRecord | null {
    if (!sessionId) return null;
    const record = this.sessions.get(sessionId);
    if (!record) return null;

    if (this.now() >= record.expiresAt) {
      this.sessions.delete(sessionId);
      return null;
    }

    return record;
  }

  public verifyCsrf(sessionId: string | undefined, csrfToken: string | undefined): boolean {
    if (!sessionId || !csrfToken) return false;
    const record = this.getValidSession(sessionId);
    if (!record) return false;
    return safeEqual(record.csrfToken, csrfToken);
  }

  public invalidate(sessionId: string | undefined): void {
    if (!sessionId) return;
    this.sessions.delete(sessionId);
  }

  public cleanupExpired(): void {
    const current = this.now();
    for (const [id, record] of this.sessions.entries()) {
      if (current >= record.expiresAt) {
        this.sessions.delete(id);
      }
    }
  }

  public clearAll(): void {
    this.sessions.clear();
  }
}

export function parseCookieHeader(headerValue: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!headerValue) return cookies;

  for (const part of headerValue.split(';')) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = part.slice(0, eqIndex).trim();
    const rawVal = part.slice(eqIndex + 1).trim();
    if (!key) continue;
    try {
      cookies[key] = decodeURIComponent(rawVal);
    } catch {
      cookies[key] = rawVal;
    }
  }

  return cookies;
}

export function formatSessionCookie(
  sessionId: string,
  options: { maxAgeSeconds: number; secure: boolean }
): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(sessionId)}`,
    'HttpOnly',
    'SameSite=Strict',
    'Path=/',
    `Max-Age=${options.maxAgeSeconds}`,
  ];
  if (options.secure) {
    parts.push('Secure');
  }
  return parts.join('; ');
}
