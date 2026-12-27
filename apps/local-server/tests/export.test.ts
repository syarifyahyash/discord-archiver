import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import type { Request, Response } from 'express';
import { EventEmitter } from 'node:events';
import { createAppContext } from '../src/app.js';
import type { ServerConfig } from '../src/config/env.js';
import { ArchiveExportService } from '../src/services/export.service.js';
import { createErrorHandler } from '../src/middleware/errorHandler.js';
import { createArchiveController } from '../src/controllers/archive.controller.js';

const GUILD_ID = '111111111111111111';
const CHANNEL_ID = '333333333333333333';
const OTHER_CHANNEL_ID = '444444444444444444';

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

function message(
  id: string,
  channelId: string,
  content: string,
  authorId = '555000000000000001'
) {
  return {
    id,
    channelId,
    guildId: GUILD_ID,
    threadId: null,
    parentChannelId: null,
    author: { id: authorId, username: 'alice', displayName: 'Alice', isBot: false },
    content,
    timestamp: '2026-01-02T03:04:05.000Z',
    editedTimestamp: null,
    type: 0,
    reference: { messageId: '100000000000000000', channelId, guildId: GUILD_ID },
    attachments: [
      {
        id: 'attachment-1',
        filename: 'file.txt',
        contentType: 'text/plain',
        size: 4,
        url: 'https://cdn.example.test/file.txt',
        proxyUrl: null,
      },
    ],
    embeds: [{ title: 'Embed', description: 'Description', url: 'https://example.test' }],
    reactions: [{ emoji: '👍', count: 2 }],
  };
}

async function authenticatedContext() {
  const context = createAppContext(testConfig);
  const boot = await request(context.app)
    .get('/api/session/bootstrap')
    .set('Host', '127.0.0.1:3001');
  const cookiePair = (boot.headers['set-cookie'] as string[])[0]!.split(';')[0]!;
  return { context, cookiePair };
}

describe('archive exports', () => {
  it('exports JSON with archive metadata and complete message metadata', async () => {
    const { context, cookiePair } = await authenticatedContext();
    const ownerSessionId = cookiePair.slice('dae_session='.length);
    const archiveId = context.archiveStore.createArchive(GUILD_ID, 'Guild Alpha', ownerSessionId);
    context.archiveStore.registerChannel(archiveId, CHANNEL_ID, 'general');
    context.archiveStore.addMessages(archiveId, [
      message('100000000000000001', CHANNEL_ID, 'hello'),
    ]);

    const response = await request(context.app)
      .get(`/api/archive/${archiveId}/export/json`)
      .set('Host', '127.0.0.1:3001')
      .set('Cookie', cookiePair);

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toContain('application/json');
    expect(response.headers['content-disposition']).toContain('attachment;');
    expect(response.body.guildName).toBe('Guild Alpha');
    expect(response.body.messages[0]).toMatchObject({
      content: 'hello',
      reference: { messageId: '100000000000000000' },
      attachments: [{ filename: 'file.txt' }],
      embeds: [{ title: 'Embed' }],
      reactions: [{ emoji: '👍', count: 2 }],
    });
  });

  it('emits safe ASCII and RFC 5987 filenames for all export formats', async () => {
    const cases = [
      { format: 'json' as const, guildName: 'ASCII Guild', channelName: 'general' },
      { format: 'csv' as const, guildName: 'Guild Name', channelName: 'channel with spaces' },
      {
        format: 'html' as const,
        guildName: 'Guild 日本 🚀 "quoted"\r\ninjected',
        channelName: 'chan/nel\\\r\nspecial',
      },
    ];

    for (const [index, testCase] of cases.entries()) {
      const { context, cookiePair } = await authenticatedContext();
      const ownerSessionId = cookiePair.slice('dae_session='.length);
      const archiveId = context.archiveStore.createArchive(
        GUILD_ID,
        testCase.guildName,
        ownerSessionId
      );
      context.archiveStore.registerChannel(archiveId, CHANNEL_ID, testCase.channelName);
      context.archiveStore.addMessages(archiveId, [
        message(`10000000000000000${index + 1}`, CHANNEL_ID, 'filename test'),
      ]);

      const response = await request(context.app)
        .get(`/api/archive/${archiveId}/export/${testCase.format}`)
        .set('Host', '127.0.0.1:3001')
        .set('Cookie', cookiePair);

      expect(response.status).toBe(200);
      const disposition = response.headers['content-disposition'];
      expect(disposition).toMatch(/^attachment; filename="[^"\r\n]*"; filename\*=UTF-8''/);
      expect(disposition).not.toMatch(/[\r\n]/);

      const sanitizedBase = testCase.guildName
        .replace(/[\u0000-\u001f\u007f"\\/:*?<>|]+/g, '_')
        .trim()
        .replace(/[. ]+$/g, '')
        .slice(0, 80);
      const expectedFilename = `${sanitizedBase}.${testCase.format}`;
      const expectedEncoded = encodeURIComponent(expectedFilename).replace(
        /[!'()*]/g,
        (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`
      );
      expect(disposition).toContain(`filename*=UTF-8''${expectedEncoded}`);
      expect(disposition).toContain(
        `filename="${expectedFilename.replace(/[^\x20-\x7e]/g, '_')}"`
      );
    }
  });

  it('exports CSV with escaping and formula injection protection', async () => {
    const { context, cookiePair } = await authenticatedContext();
    const ownerSessionId = cookiePair.slice('dae_session='.length);
    const archiveId = context.archiveStore.createArchive(GUILD_ID, 'Guild Alpha', ownerSessionId);
    context.archiveStore.registerChannel(archiveId, CHANNEL_ID, 'general');
    context.archiveStore.addMessages(archiveId, [
      message('100000000000000001', CHANNEL_ID, '=SUM(1,1), "quoted"\nnext line'),
    ]);

    const response = await request(context.app)
      .get(`/api/archive/${archiveId}/export/csv`)
      .set('Host', '127.0.0.1:3001')
      .set('Cookie', cookiePair);

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toContain('text/csv');
    expect(response.text).toContain('Guild ID,Channel ID,Channel Name');
    expect(response.text).toContain(`"'=SUM(1,1), ""quoted""\nnext line"`);
  });

  it('protects formula-like CSV values after whitespace/control characters without changing -hello', async () => {
    const { context, cookiePair } = await authenticatedContext();
    const ownerSessionId = cookiePair.slice('dae_session='.length);
    const archiveId = context.archiveStore.createArchive(GUILD_ID, 'Guild Alpha', ownerSessionId);
    context.archiveStore.registerChannel(archiveId, CHANNEL_ID, 'general');
    const values = [
      '=SUM(1,1)',
      '+CMD(...)',
      '@SUM(...)',
      ' \t=SUM(1,1)',
      '\u000b+CMD(...)',
      '\t\r\n@SUM(...)',
      '-hello',
    ];
    context.archiveStore.addMessages(
      archiveId,
      values.map((value, index) =>
        message(`10000000000000000${index + 1}`, CHANNEL_ID, value)
      )
    );

    const response = await request(context.app)
      .get(`/api/archive/${archiveId}/export/csv`)
      .set('Host', '127.0.0.1:3001')
      .set('Cookie', cookiePair);

    expect(response.status).toBe(200);
    for (const value of values.slice(0, -1)) {
      expect(response.text).toContain(`"'${value.replace(/"/g, '""')}"`);
    }
    expect(response.text).toContain('"-hello"');
    expect(response.text).not.toContain(`"' -hello"`);
  });

  it('escapes HTML content and keeps the export standalone', async () => {
    const { context, cookiePair } = await authenticatedContext();
    const ownerSessionId = cookiePair.slice('dae_session='.length);
    const archiveId = context.archiveStore.createArchive(GUILD_ID, 'Guild <Alpha>', ownerSessionId);
    context.archiveStore.registerChannel(archiveId, CHANNEL_ID, 'general');
    context.archiveStore.addMessages(archiveId, [
      message('100000000000000001', CHANNEL_ID, '<script>alert("x")</script>'),
    ]);

    const response = await request(context.app)
      .get(`/api/archive/${archiveId}/export/html`)
      .set('Host', '127.0.0.1:3001')
      .set('Cookie', cookiePair);

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toContain('text/html');
    expect(response.text).toContain('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
    expect(response.text).not.toContain('<script>alert');
    expect(response.text).toContain('https://cdn.example.test/file.txt');
  });

  it('supports channel scope, empty archives, invalid input, and ownership checks', async () => {
    const { context, cookiePair } = await authenticatedContext();
    const ownerSessionId = cookiePair.slice('dae_session='.length);
    const archiveId = context.archiveStore.createArchive(GUILD_ID, 'Guild Alpha', ownerSessionId);
    context.archiveStore.registerChannel(archiveId, CHANNEL_ID, 'general');
    context.archiveStore.registerChannel(archiveId, OTHER_CHANNEL_ID, 'random');
    context.archiveStore.addMessages(archiveId, [
      message('100000000000000001', CHANNEL_ID, 'general message'),
      message('100000000000000002', OTHER_CHANNEL_ID, 'random message'),
    ]);

    const channelResponse = await request(context.app)
      .get(`/api/archive/${archiveId}/export/json?channelId=${CHANNEL_ID}`)
      .set('Host', '127.0.0.1:3001')
      .set('Cookie', cookiePair);
    expect(channelResponse.status).toBe(200);
    expect(channelResponse.body.messages).toHaveLength(1);
    expect(channelResponse.body.messages[0].channelId).toBe(CHANNEL_ID);

    const invalidFormat = await request(context.app)
      .get(`/api/archive/${archiveId}/export/xml`)
      .set('Host', '127.0.0.1:3001')
      .set('Cookie', cookiePair);
    expect(invalidFormat.status).toBe(400);
    expect(invalidFormat.body.error.code).toBe('INVALID_EXPORT_FORMAT');

    const invalidChannel = await request(context.app)
      .get(`/api/archive/${archiveId}/export/json?channelId=not-a-snowflake`)
      .set('Host', '127.0.0.1:3001')
      .set('Cookie', cookiePair);
    expect(invalidChannel.status).toBe(400);

    const otherBoot = await request(context.app)
      .get('/api/session/bootstrap')
      .set('Host', '127.0.0.1:3001');
    const otherCookie = (otherBoot.headers['set-cookie'] as string[])[0]!.split(';')[0]!;
    const crossSession = await request(context.app)
      .get(`/api/archive/${archiveId}/export/json`)
      .set('Host', '127.0.0.1:3001')
      .set('Cookie', otherCookie);
    expect(crossSession.status).toBe(403);

    const emptyArchive = context.archiveStore.createArchive(GUILD_ID, 'Empty Guild', ownerSessionId);
    const emptyResponse = await request(context.app)
      .get(`/api/archive/${emptyArchive}/export/json`)
      .set('Host', '127.0.0.1:3001')
      .set('Cookie', cookiePair);
    expect(emptyResponse.status).toBe(200);
    expect(emptyResponse.body.messages).toEqual([]);
  });

  it('stops before writing when the client is already disconnected', async () => {
    const context = createAppContext(testConfig);
    const archiveId = context.archiveStore.createArchive(GUILD_ID, 'Guild Alpha', 'session');
    const req = { aborted: true, destroyed: true } as Request;
    const res = {
      destroyed: true,
      status: () => res,
      setHeader: () => undefined,
      write: () => true,
      end: () => undefined,
    } as unknown as Response;

    await expect(
      new ArchiveExportService(context.archiveStore).writeExport('json', archiveId, undefined, req, res)
    ).rejects.toThrow('Client disconnected');
  });

  it('stops when the client disconnects while waiting for response backpressure', async () => {
    const context = createAppContext(testConfig);
    const archiveId = context.archiveStore.createArchive(GUILD_ID, 'Guild Alpha', 'session');
    context.archiveStore.registerChannel(archiveId, CHANNEL_ID, 'general');
    context.archiveStore.addMessages(archiveId, [
      message('100000000000000001', CHANNEL_ID, 'message'),
    ]);

    const req = new EventEmitter() as Request & { aborted: boolean; destroyed: boolean };
    req.aborted = false;
    req.destroyed = false;
    const response = new EventEmitter() as Response & { destroyed: boolean };
    response.destroyed = false;
    response.status = () => response;
    response.setHeader = () => response;
    let writeCalls = 0;
    response.write = () => writeCalls++ === 0 ? false : true;
    response.end = () => response;

    const exportPromise = new ArchiveExportService(context.archiveStore).writeExport(
      'json',
      archiveId,
      undefined,
      req,
      response
    );
    response.emit('close');
    await expect(exportPromise).rejects.toThrow('Client disconnected');
    expect(response.listenerCount('drain')).toBe(0);
    expect(response.listenerCount('close')).toBe(0);
    expect(req.listenerCount('aborted')).toBe(0);
    expect(req.listenerCount('close')).toBe(0);
  });

  it('treats a normal request close as complete, but aborts an incomplete request', async () => {
    const context = createAppContext(testConfig);
    const archiveId = context.archiveStore.createArchive(GUILD_ID, 'Guild Alpha', 'session');
    const req = new EventEmitter() as Request & {
      aborted: boolean;
      destroyed: boolean;
      complete: boolean;
    };
    req.aborted = false;
    req.destroyed = false;
    req.complete = true;
    const response = new EventEmitter() as Response & { destroyed: boolean };
    response.destroyed = false;
    response.status = () => response;
    response.setHeader = () => response;
    let normalWriteCalls = 0;
    response.write = () => normalWriteCalls++ === 0 ? false : true;
    response.end = () => response;

    const exportPromise = new ArchiveExportService(context.archiveStore).writeExport(
      'json',
      archiveId,
      undefined,
      req,
      response
    );
    req.emit('close');
    response.emit('drain');
    await exportPromise;
    expect(response.listenerCount('drain')).toBe(0);
    expect(response.listenerCount('close')).toBe(0);
    expect(req.listenerCount('aborted')).toBe(0);
    expect(req.listenerCount('close')).toBe(0);

    req.complete = false;
    response.write = () => false;
    const abortedExport = new ArchiveExportService(context.archiveStore).writeExport(
      'json',
      archiveId,
      undefined,
      req,
      response
    );
    req.emit('close');
    await expect(abortedExport).rejects.toThrow('Client disconnected');
    expect(response.listenerCount('drain')).toBe(0);
    expect(response.listenerCount('close')).toBe(0);
    expect(req.listenerCount('aborted')).toBe(0);
    expect(req.listenerCount('close')).toBe(0);
  });

  it('uses normal error handling before headers and destroys after headers', async () => {
    const status = vi.fn().mockReturnThis();
    const json = vi.fn();
    const destroy = vi.fn();
    const beforeHeaders = {
      headersSent: false,
      destroyed: false,
      status,
      json,
      destroy,
    } as unknown as Response;
    createErrorHandler(testConfig)(new Error('before'), {} as Request, beforeHeaders, (() => {}) as never);
    expect(status).toHaveBeenCalledWith(500);
    expect(json).toHaveBeenCalled();
    expect(destroy).not.toHaveBeenCalled();

    const afterStatus = vi.fn();
    const afterJson = vi.fn();
    const afterDestroy = vi.fn();
    const afterHeaders = {
      headersSent: true,
      destroyed: false,
      status: afterStatus,
      json: afterJson,
      destroy: afterDestroy,
    } as unknown as Response;
    createErrorHandler(testConfig)(new Error('after'), {} as Request, afterHeaders, (() => {}) as never);
    expect(afterStatus).not.toHaveBeenCalled();
    expect(afterJson).not.toHaveBeenCalled();
    expect(afterDestroy).toHaveBeenCalledWith(expect.any(Error));
  });

  it('destroys an export response when an error occurs after streaming starts', async () => {
    const context = createAppContext(testConfig);
    const archiveId = context.archiveStore.createArchive(GUILD_ID, 'Guild Alpha', 'session');
    const destroy = vi.fn();
    const exportService = {
      writeExport: vi.fn().mockRejectedValue(new Error('stream failed')),
    } as unknown as import('../src/services/export.service.js').ArchiveExportService;
    const controller = createArchiveController(
      {} as never,
      context.archiveStore,
      exportService
    );
    const req = {
      params: { archiveId, format: 'json' },
      query: {},
      aborted: false,
      destroyed: false,
      daeSession: { id: 'session' },
    } as never;
    const res = {
      headersSent: true,
      destroyed: false,
      destroy,
    } as unknown as Response;

    await controller.exportArchive(req, res, vi.fn());
    expect(destroy).toHaveBeenCalledWith(expect.any(Error));
  });
});
