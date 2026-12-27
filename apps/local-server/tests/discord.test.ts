import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createAppContext } from '../src/app.js';
import type { ServerConfig } from '../src/config/env.js';
import { SessionStore } from '../src/services/session.service.js';
import {
  DiscordBotService,
  fetchArchivedThreads,
  type DiscordClientAdapter,
} from '../src/services/discord.service.js';

const testConfig: ServerConfig = {
  host: '127.0.0.1',
  port: 3001,
  nodeEnv: 'test',
  allowedOrigins: ['http://localhost:5173', 'http://127.0.0.1:5173'],
  allowedHosts: ['127.0.0.1', 'localhost'],
  cookieSecure: false,
  appVersion: '0.1.0',
  serviceName: 'discord-archive-local-server',
};

function createMockAdapter(options?: {
  failWith?: Error;
}): {
  adapter: DiscordClientAdapter;
  destroySpy: ReturnType<typeof vi.fn>;
  connectSpy: ReturnType<typeof vi.fn>;
} {
  const destroySpy = vi.fn().mockResolvedValue(undefined);
  const connectSpy = vi.fn().mockImplementation(async () => {
    if (options?.failWith) throw options.failWith;
    return {
      bot: {
        id: '123456789012345678',
        username: 'archive-bot',
        globalName: 'Archive Bot',
        avatarUrl: 'https://cdn.discordapp.com/avatars/123/abc.png',
      },
      guildCount: 2,
    };
  });

  const adapter: DiscordClientAdapter = {
    connect: connectSpy,
    listGuilds: vi.fn().mockResolvedValue([
      { id: '111111111111111111', name: 'Alpha Server', iconUrl: null, memberCount: 15 },
      { id: '222222222222222222', name: 'Beta Server', iconUrl: null, memberCount: 42 },
    ]),
    destroy: destroySpy,
  };

  return { adapter, destroySpy, connectSpy };
}

async function bootstrapSession(app: ReturnType<typeof createAppContext>['app']) {
  const res = await request(app)
    .get('/api/session/bootstrap')
    .set('Host', '127.0.0.1:3001');
  expect(res.status).toBe(200);
  const setCookie = res.headers['set-cookie'];
  const cookieHeader = Array.isArray(setCookie) ? setCookie[0] : setCookie;
  expect(cookieHeader).toBeDefined();
  const cookiePair = cookieHeader!.split(';')[0]!;
  return {
    cookieHeader: cookieHeader!,
    cookiePair,
    csrfToken: res.body.data.csrfToken as string,
  };
}

describe('Session & CSRF security', () => {
  it('bootstraps a session with HttpOnly, SameSite=Strict, Path=/ cookie and CSRF token', async () => {
    const { app } = createAppContext(testConfig);
    const { cookieHeader, csrfToken } = await bootstrapSession(app);

    expect(cookieHeader).toMatch(/dae_session=/);
    expect(cookieHeader).toMatch(/HttpOnly/i);
    expect(cookieHeader).toMatch(/SameSite=Strict/i);
    expect(cookieHeader).toMatch(/Path=\//i);
    expect(typeof csrfToken).toBe('string');
    expect(csrfToken.length).toBeGreaterThanOrEqual(32);
  });

  it('rejects requests without a session on protected Discord endpoints', async () => {
    const { app } = createAppContext(testConfig);

    const statusRes = await request(app)
      .get('/api/discord/status')
      .set('Host', '127.0.0.1:3001');
    expect(statusRes.status).toBe(401);
    expect(statusRes.body.error.code).toBe('SESSION_REQUIRED');

    const guildsRes = await request(app)
      .get('/api/discord/guilds')
      .set('Host', '127.0.0.1:3001');
    expect(guildsRes.status).toBe(401);
    expect(guildsRes.body.error.code).toBe('SESSION_REQUIRED');
  });

  it('rejects invalid and expired sessions', async () => {
    let fakeNow = 1_000_000;
    const sessionStore = new SessionStore({ ttlMs: 1_000, now: () => fakeNow });
    const { app } = createAppContext(testConfig, { sessionStore });

    const invalidRes = await request(app)
      .get('/api/discord/status')
      .set('Host', '127.0.0.1:3001')
      .set('Cookie', 'dae_session=invalid-id');
    expect(invalidRes.status).toBe(401);
    expect(invalidRes.body.error.code).toBe('SESSION_INVALID');

    const { cookiePair } = await bootstrapSession(app);
    fakeNow += 2_000; // expire session

    const expiredRes = await request(app)
      .get('/api/discord/status')
      .set('Host', '127.0.0.1:3001')
      .set('Cookie', cookiePair);
    expect(expiredRes.status).toBe(401);
    expect(expiredRes.body.error.code).toBe('SESSION_INVALID');
  });

  it('rejects state-changing requests missing or with invalid CSRF token', async () => {
    const { app } = createAppContext(testConfig);
    const { cookiePair } = await bootstrapSession(app);

    const missingCsrf = await request(app)
      .post('/api/discord/connect')
      .set('Host', '127.0.0.1:3001')
      .set('Cookie', cookiePair)
      .set('x-dae-client', 'web')
      .set('Content-Type', 'application/json')
      .send({ token: 'fake-token' });
    expect(missingCsrf.status).toBe(403);
    expect(missingCsrf.body.error.code).toBe('INVALID_CSRF');

    const invalidCsrf = await request(app)
      .post('/api/discord/connect')
      .set('Host', '127.0.0.1:3001')
      .set('Cookie', cookiePair)
      .set('x-dae-client', 'web')
      .set('x-csrf-token', 'wrong-csrf-token')
      .set('Content-Type', 'application/json')
      .send({ token: 'fake-token' });
    expect(invalidCsrf.status).toBe(403);
    expect(invalidCsrf.body.error.code).toBe('INVALID_CSRF');
  });

  it('rejects CSRF token belonging to a different session', async () => {
    const { app } = createAppContext(testConfig);
    const sessionA = await bootstrapSession(app);
    const sessionB = await bootstrapSession(app);

    const res = await request(app)
      .post('/api/discord/connect')
      .set('Host', '127.0.0.1:3001')
      .set('Cookie', sessionB.cookiePair)
      .set('x-dae-client', 'web')
      .set('x-csrf-token', sessionA.csrfToken)
      .set('Content-Type', 'application/json')
      .send({ token: 'dummy-token' });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('INVALID_CSRF');
  });

  it('blocks foreign Origin on session bootstrap without issuing cookie or CSRF token', async () => {
    const { app } = createAppContext(testConfig);
    const res = await request(app)
      .get('/api/session/bootstrap')
      .set('Host', '127.0.0.1:3001')
      .set('Origin', 'https://attacker.example.com');

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('INVALID_ORIGIN');
    expect(res.headers['set-cookie']).toBeUndefined();
    expect(res.body.data).toBeUndefined();
  });

  it('replaces unknown caller-supplied session cookie instead of fixating it', async () => {
    const { app } = createAppContext(testConfig);
    const fixedId = 'attacker-chosen-session-id';
    const res = await request(app)
      .get('/api/session/bootstrap')
      .set('Host', '127.0.0.1:3001')
      .set('Cookie', `dae_session=${fixedId}`);

    expect(res.status).toBe(200);
    const setCookie = res.headers['set-cookie'];
    const cookieHeader = Array.isArray(setCookie) ? setCookie[0] : setCookie;
    expect(cookieHeader).toBeDefined();
    expect(cookieHeader).not.toContain(fixedId);
  });

  it('adds Secure cookie flag when cookieSecure is true (HTTPS mode)', async () => {
    const httpsConfig: ServerConfig = { ...testConfig, cookieSecure: true };
    const { app } = createAppContext(httpsConfig);
    const { cookieHeader } = await bootstrapSession(app);

    expect(cookieHeader).toMatch(/;\s*Secure/i);
    expect(cookieHeader).toMatch(/HttpOnly/i);
    expect(cookieHeader).toMatch(/SameSite=Strict/i);
  });

  it('cleans up expired sessions and enforces maxSessions bound', () => {
    let fakeNow = 10_000;
    const store = new SessionStore({ ttlMs: 1_000, maxSessions: 2, now: () => fakeNow });

    const s1 = store.createSession();
    const s2 = store.createSession();
    expect(store.size).toBe(2);

    // Creating a 3rd session evicts oldest (s1).
    const s3 = store.createSession();
    expect(store.size).toBe(2);
    expect(store.getValidSession(s1.id)).toBeNull();
    expect(store.getValidSession(s2.id)).not.toBeNull();
    expect(store.getValidSession(s3.id)).not.toBeNull();

    // Advance past TTL and run cleanup.
    fakeNow += 2_000;
    store.cleanupExpired();
    expect(store.size).toBe(0);
  });
});

describe('Discord bot integration lifecycle & token protection', () => {
  it('requests all supported public archived threads instead of stopping at 100', async () => {
    const threads = Array.from({ length: 150 }, (_, index) => ({
      id: String(index),
    })) as never[];
    const fetchArchived = vi.fn().mockResolvedValue({
      threads: { values: () => threads.values() },
    });

    const result = await fetchArchivedThreads({ fetchArchived }, 'public', true);

    expect(result).toHaveLength(150);
    expect(fetchArchived).toHaveBeenCalledWith({ type: 'public', fetchAll: true });
  });

  it('rejects empty bot tokens', async () => {
    const discordService = new DiscordBotService(() => createMockAdapter().adapter);
    const { app } = createAppContext(testConfig, { discordService });
    const { cookiePair, csrfToken } = await bootstrapSession(app);

    const res = await request(app)
      .post('/api/discord/connect')
      .set('Host', '127.0.0.1:3001')
      .set('Cookie', cookiePair)
      .set('x-dae-client', 'web')
      .set('x-csrf-token', csrfToken)
      .set('Content-Type', 'application/json')
      .send({ token: '   ' });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('EMPTY_BOT_TOKEN');
  });

  it('returns safe error without leaking token and destroys dangling client on failure', async () => {
    const secretToken = 'SECRET_TEST_TOKEN_123456.abcdef.9876543210SECRET';
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { adapter, destroySpy } = createMockAdapter({
      failWith: new Error(`An invalid token was provided: ${secretToken}`),
    });

    const discordService = new DiscordBotService(() => adapter);
    const { app } = createAppContext(testConfig, { discordService });
    const { cookiePair, csrfToken } = await bootstrapSession(app);

    const res = await request(app)
      .post('/api/discord/connect')
      .set('Host', '127.0.0.1:3001')
      .set('Cookie', cookiePair)
      .set('x-dae-client', 'web')
      .set('x-csrf-token', csrfToken)
      .set('Content-Type', 'application/json')
      .send({ token: secretToken });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_BOT_TOKEN');
    expect(JSON.stringify(res.body)).not.toContain(secretToken);
    expect(destroySpy).toHaveBeenCalled();

    const logged = consoleErrorSpy.mock.calls.flat().join(' ');
    expect(logged).not.toContain(secretToken);
    consoleErrorSpy.mockRestore();
  });

  it('maps disallowed intents (4014) to actionable error', async () => {
    const err = Object.assign(new Error('Used disallowed intents'), {
      code: 'DisallowedIntents',
    });
    const { adapter } = createMockAdapter({ failWith: err });
    const discordService = new DiscordBotService(() => adapter);
    const { app } = createAppContext(testConfig, { discordService });
    const { cookiePair, csrfToken } = await bootstrapSession(app);

    const res = await request(app)
      .post('/api/discord/connect')
      .set('Host', '127.0.0.1:3001')
      .set('Cookie', cookiePair)
      .set('x-dae-client', 'web')
      .set('x-csrf-token', csrfToken)
      .set('Content-Type', 'application/json')
      .send({ token: 'some-token' });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('DISALLOWED_INTENTS');
    expect(res.body.error.message).toMatch(/Message Content Intent/i);
  });

  it('redacts dummy token from unexpected adapter errors and status.lastError', async () => {
    const dummyToken = 'DUMMY_SECRET_TOKEN_987654.xyz123.0123456789DUMMY';
    const { adapter, destroySpy } = createMockAdapter({
      failWith: new Error(`Unexpected failure with ${dummyToken}`),
    });
    const discordService = new DiscordBotService(() => adapter);
    const { app } = createAppContext(testConfig, { discordService });
    const { cookiePair, csrfToken } = await bootstrapSession(app);

    const connectRes = await request(app)
      .post('/api/discord/connect')
      .set('Host', '127.0.0.1:3001')
      .set('Cookie', cookiePair)
      .set('x-dae-client', 'web')
      .set('x-csrf-token', csrfToken)
      .set('Content-Type', 'application/json')
      .send({ token: dummyToken });

    expect(connectRes.status).toBe(400);
    expect(connectRes.body.error.code).toBe('DISCORD_CONNECT_FAILED');
    expect(JSON.stringify(connectRes.body)).not.toContain(dummyToken);
    expect(destroySpy).toHaveBeenCalled();

    const statusRes = await request(app)
      .get('/api/discord/status')
      .set('Host', '127.0.0.1:3001')
      .set('Cookie', cookiePair);
    expect(statusRes.status).toBe(200);
    expect(JSON.stringify(statusRes.body)).not.toContain(dummyToken);
  });

  it('completes connect -> status -> guilds -> disconnect lifecycle without returning token', async () => {
    const secretToken = 'LIFECYCLE_TOKEN_123456.abcdef.9876543210SECRET';
    const { adapter, destroySpy } = createMockAdapter();
    const discordService = new DiscordBotService(() => adapter);
    const { app } = createAppContext(testConfig, { discordService });
    const { cookiePair, csrfToken } = await bootstrapSession(app);

    const guildsBefore = await request(app)
      .get('/api/discord/guilds')
      .set('Host', '127.0.0.1:3001')
      .set('Cookie', cookiePair);
    expect(guildsBefore.status).toBe(409);
    expect(guildsBefore.body.error.code).toBe('BOT_NOT_CONNECTED');

    const connectRes = await request(app)
      .post('/api/discord/connect')
      .set('Host', '127.0.0.1:3001')
      .set('Cookie', cookiePair)
      .set('x-dae-client', 'web')
      .set('x-csrf-token', csrfToken)
      .set('Content-Type', 'application/json')
      .send({ token: secretToken });

    expect(connectRes.status).toBe(200);
    expect(connectRes.body.data.state).toBe('connected');
    expect(connectRes.body.data.bot.username).toBe('archive-bot');
    expect(JSON.stringify(connectRes.body)).not.toContain(secretToken);

    const statusRes = await request(app)
      .get('/api/discord/status')
      .set('Host', '127.0.0.1:3001')
      .set('Cookie', cookiePair);
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.data.state).toBe('connected');
    expect(JSON.stringify(statusRes.body)).not.toContain(secretToken);

    const guildsRes = await request(app)
      .get('/api/discord/guilds')
      .set('Host', '127.0.0.1:3001')
      .set('Cookie', cookiePair);
    expect(guildsRes.status).toBe(200);
    expect(guildsRes.body.data.guilds).toHaveLength(2);
    expect(guildsRes.body.data.guilds[0].name).toBe('Alpha Server');

    const disconnectRes = await request(app)
      .post('/api/discord/disconnect')
      .set('Host', '127.0.0.1:3001')
      .set('Cookie', cookiePair)
      .set('x-dae-client', 'web')
      .set('x-csrf-token', csrfToken)
      .set('Content-Type', 'application/json')
      .send({});

    expect(disconnectRes.status).toBe(200);
    expect(disconnectRes.body.data.state).toBe('disconnected');
    expect(destroySpy).toHaveBeenCalled();
  });
});
