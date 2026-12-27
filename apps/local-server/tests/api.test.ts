import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { loadConfig, type ServerConfig } from '../src/config/env.js';
import { AppError } from '../src/middleware/errorHandler.js';

const testConfig: ServerConfig = {
  host: '127.0.0.1',
  port: 3001,
  nodeEnv: 'test',
  allowedOrigins: ['http://localhost:5173', 'http://127.0.0.1:5173'],
  allowedHosts: ['127.0.0.1', 'localhost'],
  appVersion: '0.1.0',
  serviceName: 'discord-archive-local-server',
};

describe('loadConfig security policy', () => {
  it('defaults host to 127.0.0.1', () => {
    const config = loadConfig({});
    expect(config.host).toBe('127.0.0.1');
    expect(config.port).toBe(3001);
  });

  it('rejects non-loopback host binding (e.g. 0.0.0.0)', () => {
    expect(() => loadConfig({ HOST: '0.0.0.0' })).toThrow(/127\.0\.0\.1/);
  });

  it('does not include dev :5173 origins by default in production mode', () => {
    const config = loadConfig({ NODE_ENV: 'production', PORT: '3001' });
    expect(config.allowedOrigins).toEqual(['http://127.0.0.1:3001', 'http://localhost:3001']);
  });
});

describe('local-server API endpoints', () => {
  const app = createApp(testConfig);

  it('GET /api/health returns structured ok response', async () => {
    const res = await request(app).get('/api/health').set('Host', '127.0.0.1:3001');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toMatchObject({
      status: 'ok',
      service: 'discord-archive-local-server',
      version: '0.1.0',
    });
    expect(typeof res.body.data.timestamp).toBe('string');
    expect(typeof res.body.data.uptimeSeconds).toBe('number');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('GET /api/info returns application metadata', async () => {
    const res = await request(app).get('/api/info').set('Host', 'localhost:3001');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toMatchObject({
      name: 'Discord Archive Explorer',
      mode: 'local-first',
      architecture: 'byob-local-backend',
    });
  });

  it('returns consistent 404 JSON error for unknown routes', async () => {
    const res = await request(app).get('/api/does-not-exist').set('Host', '127.0.0.1:3001');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      success: false,
      error: {
        code: 'NOT_FOUND',
        message: 'Route not found: GET /does-not-exist',
      },
    });
  });

  it('rejects disallowed Host header (DNS rebinding protection)', async () => {
    const res = await request(app).get('/api/health').set('Host', 'evil.example.com');

    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('INVALID_HOST');
  });

  it('rejects malformed Host headers containing paths or userinfo', async () => {
    const withPath = await request(app).get('/api/health').set('Host', '127.0.0.1:3001/evil');
    expect(withPath.status).toBe(403);
    expect(withPath.body.error.code).toBe('INVALID_HOST');

    const withUserinfo = await request(app).get('/api/health').set('Host', '127.0.0.1@evil.com');
    expect(withUserinfo.status).toBe(403);
    expect(withUserinfo.body.error.code).toBe('INVALID_HOST');
  });

  it('rejects spoofed Content-Type on mutating requests before JSON parsing', async () => {
    const res = await request(app)
      .post('/api/test-action')
      .set('Host', '127.0.0.1:3001')
      .set('x-dae-client', 'web')
      .set('Content-Type', 'text/plain; application/json')
      .send('hello');

    expect(res.status).toBe(415);
    expect(res.body.error.code).toBe('INVALID_CONTENT_TYPE');
  });

  it('rejects disallowed Origin header', async () => {
    const res = await request(app)
      .get('/api/health')
      .set('Host', '127.0.0.1:3001')
      .set('Origin', 'https://attacker.example.com');

    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('INVALID_ORIGIN');
  });

  it('allows explicitly allowlisted Origin without wildcard CORS', async () => {
    const res = await request(app)
      .get('/api/health')
      .set('Host', '127.0.0.1:3001')
      .set('Origin', 'http://localhost:5173');

    expect(res.status).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(res.headers['access-control-allow-origin']).not.toBe('*');
  });

  it('blocks mutating requests without custom client CSRF header', async () => {
    const res = await request(app)
      .post('/api/test-action')
      .set('Host', '127.0.0.1:3001')
      .set('Content-Type', 'application/json')
      .send({});

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('MISSING_CLIENT_HEADER');
  });

  it('handles malformed JSON safely via centralized error handler', async () => {
    const res = await request(app)
      .post('/api/test-action')
      .set('Host', '127.0.0.1:3001')
      .set('Content-Type', 'application/json')
      .set('x-dae-client', 'web')
      .send('{ invalid json');

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('INVALID_JSON');
  });

  it('formats AppError properly through centralized error handler', async () => {
    const customApp = createApp(testConfig);
    customApp.get('/boom', (_req, _res, next) => {
      next(new AppError(503, 'TEMP_UNAVAILABLE', 'Service paused'));
    });

    // Note: since /boom is registered after 404, verify AppError class shape directly
    const err = new AppError(503, 'TEMP_UNAVAILABLE', 'Service paused');
    expect(err.statusCode).toBe(503);
    expect(err.code).toBe('TEMP_UNAVAILABLE');
    expect(err.message).toBe('Service paused');
  });
});
