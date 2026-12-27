import { ChannelType } from 'discord.js';
import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createAppContext } from '../src/app.js';
import type { ServerConfig } from '../src/config/env.js';
import {
  DiscordBotService,
  type DiscordClientAdapter,
  type RawChannelDescriptor,
  type RawDiscordMessage,
} from '../src/services/discord.service.js';
import { ChannelDiscoveryService } from '../src/services/channelDiscovery.service.js';
import { ArchiveStore } from '../src/services/archiveStore.service.js';
import { ExtractionEngine } from '../src/services/extraction.service.js';
import type { NormalizedMessage } from '@discord-archiver/shared-types';

const GUILD_A = '111111111111111111';
const GUILD_B = '222222222222222222';
const CH_TEXT = '333333333333333333';
const CH_NO_VIEW = '444444444444444444';
const CH_NO_HIST = '555555555555555555';
const CH_FORUM = '666666666666666666';
const CH_PUB_THREAD = '777777777777777777';
const CH_PRIV_THREAD_OK = '888888888888888888';
const CH_ARCH_PUB_THREAD = '999999999999999999';
const CH_ARCH_PRIV_NO_ACCESS = '101010101010101010';
const CH_VOICE_NO_CONNECT = '121212121212121212';
const CH_VOICE_WITH_CONNECT = '131313131313131313';
const TEST_SESSION_ID = 'test-session';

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

function makeMessage(idNum: number, channelId: string, guildId = GUILD_A): RawDiscordMessage {
  return {
    id: String(1_000_000_000_000_000_000n + BigInt(idNum)),
    channelId,
    guildId,
    authorId: '555000000000000001',
    authorUsername: 'alice',
    authorDisplayName: 'Alice',
    authorIsBot: false,
    content: `Message #${idNum}`,
    timestamp: new Date(1_700_000_000_000 + idNum * 1000).toISOString(),
    editedTimestamp: null,
    type: 0,
    reference: null,
    attachments: [],
    embeds: [],
    reactions: [],
  };
}

function makeNormalizedMessage(
  id: string,
  channelId: string,
  authorId: string,
  timestamp: string,
  content: string
): NormalizedMessage {
  return {
    id,
    channelId,
    guildId: GUILD_A,
    threadId: null,
    parentChannelId: null,
    author: { id: authorId, username: authorId, displayName: null, isBot: false },
    content,
    timestamp,
    editedTimestamp: null,
    type: 0,
    reference: null,
    attachments: [],
    embeds: [],
    reactions: [],
  };
}

function makeChannel(overrides: Partial<RawChannelDescriptor> & { id: string; name: string }): RawChannelDescriptor {
  return {
    guildId: GUILD_A,
    rawType: ChannelType.GuildText,
    parentId: null,
    parentName: null,
    position: 0,
    isThread: false,
    isPrivateThread: false,
    isArchived: false,
    canViewChannel: true,
    canReadHistory: true,
    canConnectVoice: true,
    isThreadMember: false,
    ...overrides,
  };
}

function createHarness(options?: {
  guilds?: Array<{ id: string; name: string }>;
  channels?: RawChannelDescriptor[];
  fetchMessagesPage?: DiscordClientAdapter['fetchMessagesPage'];
  maxMessagesPerArchive?: number;
  maxTerminalJobs?: number;
}) {
  const guilds = (options?.guilds ?? [{ id: GUILD_A, name: 'Guild Alpha' }]).map((g) => ({
    ...g,
    iconUrl: null,
    memberCount: 10,
  }));

  const adapter: DiscordClientAdapter = {
    connect: vi.fn().mockResolvedValue({
      bot: { id: '900000000000000001', username: 'test-bot', globalName: null, avatarUrl: null },
      guildCount: guilds.length,
    }),
    listGuilds: vi.fn().mockResolvedValue(guilds),
    listGuildChannels: vi.fn().mockResolvedValue(options?.channels ?? []),
    fetchMessagesPage: options?.fetchMessagesPage ?? vi.fn().mockResolvedValue([]),
    destroy: vi.fn().mockResolvedValue(undefined),
  };

  const discordService = new DiscordBotService(() => adapter);
  const discoveryService = new ChannelDiscoveryService(discordService);
  const archiveStore = new ArchiveStore({
    maxMessagesPerArchive: options?.maxMessagesPerArchive ?? 100_000,
  });
  const extractionEngine = new ExtractionEngine(discordService, discoveryService, archiveStore, {
    sleepFn: async () => {},
    maxTerminalJobs: options?.maxTerminalJobs,
  });

  return { adapter, discordService, discoveryService, archiveStore, extractionEngine };
}

async function waitForJobTerminal(engine: ExtractionEngine, jobId: string) {
  for (let i = 0; i < 100; i += 1) {
    const status = engine.getJobStatus(jobId);
    if (status.status !== 'running' && status.status !== 'queued') {
      return status;
    }
    await new Promise((r) => setTimeout(r, 10));
  }
  return engine.getJobStatus(jobId);
}

describe('ChannelDiscoveryService', () => {
  it('handles guild with no channels', async () => {
    const { discordService, discoveryService } = createHarness({ channels: [] });
    await discordService.connect('dummy-token');

    const result = await discoveryService.discoverGuildChannels(GUILD_A);
    expect(result.channels).toEqual([]);
    expect(result.accessibleCount).toBe(0);
    expect(result.inaccessibleCount).toBe(0);
  });

  it('evaluates permissions across text, announcement, forum, voice, and thread types', async () => {
    const channels: RawChannelDescriptor[] = [
      makeChannel({ id: CH_TEXT, name: 'general', rawType: ChannelType.GuildText }),
      makeChannel({ id: CH_NO_VIEW, name: 'secret', canViewChannel: false }),
      makeChannel({ id: CH_NO_HIST, name: 'no-history', canReadHistory: false }),
      makeChannel({ id: CH_FORUM, name: 'help-forum', rawType: ChannelType.GuildForum }),
      makeChannel({
        id: CH_VOICE_NO_CONNECT,
        name: 'voice-chat',
        rawType: ChannelType.GuildVoice,
        canConnectVoice: false,
      }),
      makeChannel({
        id: CH_VOICE_WITH_CONNECT,
        name: 'voice-with-connect',
        rawType: ChannelType.GuildVoice,
        canConnectVoice: true,
      }),
      makeChannel({
        id: CH_PUB_THREAD,
        name: 'public-thread',
        rawType: ChannelType.PublicThread,
        parentId: CH_TEXT,
        isThread: true,
      }),
      makeChannel({
        id: CH_PRIV_THREAD_OK,
        name: 'private-joined',
        rawType: ChannelType.PrivateThread,
        parentId: CH_TEXT,
        isThread: true,
        isPrivateThread: true,
        isThreadMember: true,
      }),
      makeChannel({
        id: CH_ARCH_PUB_THREAD,
        name: 'archived-public',
        rawType: ChannelType.PublicThread,
        parentId: CH_FORUM,
        isThread: true,
        isArchived: true,
      }),
      makeChannel({
        id: CH_ARCH_PRIV_NO_ACCESS,
        name: 'archived-private-locked',
        rawType: ChannelType.PrivateThread,
        parentId: CH_TEXT,
        isThread: true,
        isPrivateThread: true,
        isArchived: true,
        isThreadMember: false,
      }),
    ];

    const { discordService, discoveryService } = createHarness({ channels });
    await discordService.connect('dummy-token');

    const result = await discoveryService.discoverGuildChannels(GUILD_A);
    const byId = new Map(result.channels.map((c) => [c.id, c]));

    expect(byId.get(CH_TEXT)?.permissions.isAccessible).toBe(true);
    expect(byId.get(CH_NO_VIEW)?.permissions.isAccessible).toBe(false);
    expect(byId.get(CH_NO_VIEW)?.permissions.reason).toMatch(/VIEW_CHANNEL/);
    expect(byId.get(CH_NO_HIST)?.permissions.isAccessible).toBe(false);
    expect(byId.get(CH_NO_HIST)?.permissions.reason).toMatch(/READ_MESSAGE_HISTORY/);
    expect(byId.get(CH_FORUM)?.type).toBe('forum');
    expect(byId.get(CH_FORUM)?.permissions.supportsHistory).toBe(false);
    expect(byId.get(CH_VOICE_NO_CONNECT)?.permissions.isAccessible).toBe(false);
    expect(byId.get(CH_VOICE_WITH_CONNECT)?.permissions.isAccessible).toBe(false);
    expect(byId.get(CH_VOICE_WITH_CONNECT)?.permissions.supportsHistory).toBe(false);
    expect(byId.get(CH_PUB_THREAD)?.permissions.isAccessible).toBe(true);
    expect(byId.get(CH_PRIV_THREAD_OK)?.permissions.isAccessible).toBe(true);
    expect(byId.get(CH_ARCH_PUB_THREAD)?.type).toBe('archived_public_thread');
    expect(byId.get(CH_ARCH_PUB_THREAD)?.permissions.isAccessible).toBe(true);
    expect(byId.get(CH_ARCH_PRIV_NO_ACCESS)?.type).toBe('archived_private_thread');
    expect(byId.get(CH_ARCH_PRIV_NO_ACCESS)?.permissions.isAccessible).toBe(false);
    expect(result.accessibleCount).toBe(4);
  });
});

describe('ExtractionEngine — pagination, threads, reliability', () => {
  it('handles <100, exactly 100, >100, 0 messages, and deduplication', async () => {
    const dataset250 = Array.from({ length: 250 }, (_, i) => makeMessage(250 - i, CH_TEXT));
    const dataset100 = Array.from({ length: 100 }, (_, i) => makeMessage(1_000 - i, CH_NO_VIEW));

    const fetchPage = vi.fn(async (channelId: string, opts: { before?: string; limit: number }) => {
      if (channelId === CH_FORUM) return [];
      const source = channelId === CH_TEXT ? dataset250 : dataset100;
      const startIndex = opts.before
        ? source.findIndex((m) => m.id === opts.before) + 1
        : 0;
      if (startIndex < 0 || startIndex >= source.length) return [];
      const slice = source.slice(startIndex, startIndex + opts.limit);
      // Inject a duplicate of the first item on page 2 to verify deduplication.
      if (opts.before && slice.length > 0 && channelId === CH_TEXT) {
        return [source[startIndex - 1]!, ...slice];
      }
      return slice;
    });

    const channels = [
      makeChannel({ id: CH_TEXT, name: '250-msgs' }),
      makeChannel({ id: CH_NO_VIEW, name: '100-msgs', canViewChannel: true }),
      makeChannel({ id: CH_FORUM, name: '0-msgs', rawType: ChannelType.GuildText }),
    ];

    const { discordService, extractionEngine, archiveStore } = createHarness({
      channels,
      fetchMessagesPage: fetchPage,
    });
    await discordService.connect('dummy-token');

    const job = await extractionEngine.startExtraction({
      guildId: GUILD_A,
      channelIds: [CH_TEXT, CH_NO_VIEW, CH_FORUM],
      includeThreads: false,
      mode: 'all',
    }, TEST_SESSION_ID);

    const done = await waitForJobTerminal(extractionEngine, job.jobId);
    expect(done.status).toBe('completed');
    expect(done.fetchedMessages).toBe(350);
    expect(done.completedChannels).toBe(3);

    const summary = archiveStore.getSummary(done.archiveId);
    expect(summary.messageCount).toBe(350);
  });

  it('prevents infinite loops when pagination cursor stops advancing', async () => {
    const stuckMsg = makeMessage(1, CH_TEXT);
    const fetchPage = vi.fn().mockResolvedValue(Array.from({ length: 100 }, () => stuckMsg));
    const channels = [makeChannel({ id: CH_TEXT, name: 'stuck' })];

    const { discordService, extractionEngine } = createHarness({
      channels,
      fetchMessagesPage: fetchPage,
    });
    await discordService.connect('dummy-token');

    const job = await extractionEngine.startExtraction({
      guildId: GUILD_A,
      channelIds: [CH_TEXT],
      mode: 'all',
    }, TEST_SESSION_ID);

    const done = await waitForJobTerminal(extractionEngine, job.jobId);
    expect(done.status).toBe('completed');
    expect(done.fetchedMessages).toBe(1);
    expect(fetchPage).toHaveBeenCalledTimes(2);
  });

  it('extracts accessible threads without duplicating parent/thread and skips inaccessible private archived threads', async () => {
    const fetchPage = vi.fn(async (channelId: string) => {
      if (channelId === CH_TEXT) return [makeMessage(1, CH_TEXT)];
      if (channelId === CH_PUB_THREAD) return [makeMessage(2, CH_PUB_THREAD)];
      if (channelId === CH_PRIV_THREAD_OK) return [makeMessage(3, CH_PRIV_THREAD_OK)];
      if (channelId === CH_ARCH_PUB_THREAD) return [makeMessage(4, CH_ARCH_PUB_THREAD)];
      return [];
    });

    const channels = [
      makeChannel({ id: CH_TEXT, name: 'parent' }),
      makeChannel({
        id: CH_PUB_THREAD,
        name: 'active-pub',
        rawType: ChannelType.PublicThread,
        parentId: CH_TEXT,
        isThread: true,
      }),
      makeChannel({
        id: CH_PRIV_THREAD_OK,
        name: 'active-priv-ok',
        rawType: ChannelType.PrivateThread,
        parentId: CH_TEXT,
        isThread: true,
        isPrivateThread: true,
        isThreadMember: true,
      }),
      makeChannel({
        id: CH_ARCH_PUB_THREAD,
        name: 'arch-pub',
        rawType: ChannelType.PublicThread,
        parentId: CH_TEXT,
        isThread: true,
        isArchived: true,
      }),
      makeChannel({
        id: CH_ARCH_PRIV_NO_ACCESS,
        name: 'arch-priv-locked',
        rawType: ChannelType.PrivateThread,
        parentId: CH_TEXT,
        isThread: true,
        isPrivateThread: true,
        isArchived: true,
        isThreadMember: false,
      }),
    ];

    const { discordService, extractionEngine } = createHarness({
      channels,
      fetchMessagesPage: fetchPage,
    });
    await discordService.connect('dummy-token');

    // Pass both parent and child thread ID with includeThreads=true to verify no double-fetch.
    const job = await extractionEngine.startExtraction({
      guildId: GUILD_A,
      channelIds: [CH_TEXT, CH_PUB_THREAD],
      includeThreads: true,
      mode: 'all',
    }, TEST_SESSION_ID);

    const done = await waitForJobTerminal(extractionEngine, job.jobId);
    expect(done.status).toBe('completed');
    expect(done.fetchedMessages).toBe(4);
    expect(done.completedChannels).toBe(4);
    expect(done.skippedChannels).toBe(1);
    expect(fetchPage).toHaveBeenCalledTimes(4);
  });

  it('handles rate limit (429), transient retry, and preserves partial results on subsequent failure', async () => {
    let calls = 0;
    const fetchPage = vi.fn(async (channelId: string) => {
      calls += 1;
      if (channelId === CH_TEXT && calls === 1) {
        throw Object.assign(new Error('Rate limited'), { status: 429, retryAfter: 100 });
      }
      if (channelId === CH_TEXT && calls === 2) {
        throw new Error('Transient socket reset');
      }
      if (channelId === CH_TEXT) {
        return [makeMessage(10, CH_TEXT), makeMessage(9, CH_TEXT)];
      }
      // Second channel permanently fails
      throw new Error('Permanent network outage');
    });

    const channels = [
      makeChannel({ id: CH_TEXT, name: 'ok-after-retry' }),
      makeChannel({ id: CH_NO_VIEW, name: 'fails-later', canViewChannel: true }),
    ];

    const { discordService, extractionEngine, archiveStore } = createHarness({
      channels,
      fetchMessagesPage: fetchPage,
    });
    await discordService.connect('dummy-token');

    const job = await extractionEngine.startExtraction({
      guildId: GUILD_A,
      channelIds: [CH_TEXT, CH_NO_VIEW],
      mode: 'all',
    }, TEST_SESSION_ID);

    const done = await waitForJobTerminal(extractionEngine, job.jobId);
    expect(done.status).toBe('completed');
    expect(done.fetchedMessages).toBe(2);
    expect(done.completedChannels).toBe(1);
    expect(done.skippedChannels).toBe(1);
    expect(archiveStore.getSummary(done.archiveId).messageCount).toBe(2);
  });

  it('supports cancellation mid-job while preserving partial messages', async () => {
    let pageCalls = 0;
    const batch = Array.from({ length: 100 }, (_, i) => makeMessage(500 - i, CH_TEXT));

    const { discordService, extractionEngine, archiveStore } = createHarness({
      channels: [makeChannel({ id: CH_TEXT, name: 'long-channel' })],
      fetchMessagesPage: vi.fn(async () => {
        pageCalls += 1;
        await new Promise((r) => setTimeout(r, 15));
        return batch.map((m) => ({
          ...m,
          id: String(BigInt(m.id) - BigInt(pageCalls * 1000)),
        }));
      }),
    });
    await discordService.connect('dummy-token');

    const job = await extractionEngine.startExtraction({
      guildId: GUILD_A,
      channelIds: [CH_TEXT],
      mode: 'all',
    }, TEST_SESSION_ID);

    await new Promise((r) => setTimeout(r, 25));
    const cancelled = extractionEngine.cancelJob(job.jobId);
    expect(cancelled.status).toBe('cancelled');
    expect(archiveStore.getSummary(job.archiveId).messageCount).toBeGreaterThanOrEqual(100);
  });

  it('fails gracefully if Discord bot disconnects during extraction', async () => {
    const channels = [makeChannel({ id: CH_TEXT, name: 'disconnect-midway' })];
    let discordSvc!: DiscordBotService;

    const { discordService, extractionEngine } = createHarness({
      channels,
      fetchMessagesPage: vi.fn(async () => {
        await discordSvc.disconnect();
        return [makeMessage(1, CH_TEXT)];
      }),
    });
    discordSvc = discordService;
    await discordService.connect('dummy-token');

    const job = await extractionEngine.startExtraction({
      guildId: GUILD_A,
      channelIds: [CH_TEXT],
      mode: 'all',
    }, TEST_SESSION_ID);

    // Trigger second channel or page after disconnect by checking status
    const done = await waitForJobTerminal(extractionEngine, job.jobId);
    expect(['completed', 'failed']).toContain(done.status);
  });

  it('uses inclusive UTC whole-day date boundaries', async () => {
    const messages = [
      {
        ...makeMessage(20, CH_TEXT),
        timestamp: '2024-01-01T00:00:00.000Z',
      },
      {
        ...makeMessage(21, CH_TEXT),
        timestamp: '2024-01-01T23:59:59.999Z',
      },
      {
        ...makeMessage(22, CH_TEXT),
        timestamp: '2024-01-02T00:00:00.000Z',
      },
    ];
    const { discordService, extractionEngine, archiveStore } = createHarness({
      channels: [makeChannel({ id: CH_TEXT, name: 'dated' })],
      fetchMessagesPage: vi.fn().mockResolvedValue(messages),
    });
    await discordService.connect('dummy-token');

    const job = await extractionEngine.startExtraction(
      {
        guildId: GUILD_A,
        channelIds: [CH_TEXT],
        mode: 'date_range',
        afterDate: '2024-01-01',
        beforeDate: '2024-01-01',
      },
      TEST_SESSION_ID
    );

    const done = await waitForJobTerminal(extractionEngine, job.jobId);
    expect(done.fetchedMessages).toBe(2);
    expect(archiveStore.getSummary(done.archiveId).messageCount).toBe(2);
  });

  it('bounds terminal job metadata without deleting archives', async () => {
    const { discordService, extractionEngine, archiveStore } = createHarness({
      channels: [
        makeChannel({
          id: CH_VOICE_WITH_CONNECT,
          name: 'voice',
          rawType: ChannelType.GuildVoice,
        }),
      ],
      maxTerminalJobs: 2,
    });
    await discordService.connect('dummy-token');

    const jobs = [];
    for (let i = 0; i < 3; i += 1) {
      jobs.push(
        await extractionEngine.startExtraction(
          {
            guildId: GUILD_A,
            channelIds: [CH_VOICE_WITH_CONNECT],
            mode: 'all',
          },
          TEST_SESSION_ID
        )
      );
    }

    expect(() => extractionEngine.getJobStatus(jobs[0]!.jobId)).toThrow('Extraction job not found.');
    expect(extractionEngine.getJobStatus(jobs[1]!.jobId).status).toBe('completed');
    expect(extractionEngine.getJobStatus(jobs[2]!.jobId).status).toBe('completed');
    expect(archiveStore.hasArchive(jobs[0]!.archiveId)).toBe(true);
  });
});

describe('ArchiveStore', () => {
  it('stores, deduplicates, paginates, enforces storage cap, and deletes archives', () => {
    const store = new ArchiveStore({ maxMessagesPerArchive: 3 });
    const archiveId = store.createArchive(GUILD_A, 'Guild Alpha', TEST_SESSION_ID);
    store.registerChannel(archiveId, CH_TEXT, 'general');

    const dummyChannel = {
      id: CH_TEXT,
      guildId: GUILD_A,
      name: 'general',
      type: 'text' as const,
      rawType: 0,
      parentId: null,
      parentName: null,
      position: 0,
      isThread: false,
      isArchived: false,
      permissions: {
        canViewChannel: true,
        canReadHistory: true,
        isAccessible: true,
        supportsHistory: true,
        reason: null,
      },
    };

    const msgs = [1, 1, 2, 3, 4].map((n) => ({
      id: String(1_000_000_000_000_000_000n + BigInt(n)),
      channelId: dummyChannel.id,
      guildId: GUILD_A,
      threadId: null,
      parentChannelId: null,
      author: { id: '1', username: 'u', displayName: null, isBot: false },
      content: `m${n}`,
      timestamp: new Date().toISOString(),
      editedTimestamp: null,
      type: 0,
      reference: null,
      attachments: [],
      embeds: [],
      reactions: [],
    }));

    const res = store.addMessages(archiveId, msgs);
    expect(res.added).toBe(3);
    expect(res.limitReached).toBe(true);

    const page1 = store.getMessagesPage(archiveId, { offset: 0, limit: 2 });
    expect(page1.totalCount).toBe(3);
    expect(page1.messages).toHaveLength(2);
    expect(page1.hasMore).toBe(true);

    const page2 = store.getMessagesPage(archiveId, { offset: 2, limit: 2 });
    expect(page2.messages).toHaveLength(1);
    expect(page2.hasMore).toBe(false);

    expect(store.deleteArchive(archiveId)).toBe(true);
    expect(store.hasArchive(archiveId)).toBe(false);
  });

  it('filters channel messages by search, author, date range, and combined AND criteria', () => {
    const store = new ArchiveStore();
    const archiveId = store.createArchive(GUILD_A, 'Guild Alpha', TEST_SESSION_ID);
    const otherChannel = CH_NO_VIEW;
    const authorA = '555000000000000001';
    const authorB = '666000000000000001';
    store.registerChannel(archiveId, CH_TEXT, 'general');
    store.registerChannel(archiveId, otherChannel, 'random');
    store.addMessages(archiveId, [
      makeNormalizedMessage('100000000000000001', CH_TEXT, authorA, '2026-01-01T00:00:00.000Z', 'Hello first'),
      makeNormalizedMessage('100000000000000002', CH_TEXT, authorB, '2026-01-02T12:00:00.000Z', 'hello second'),
      makeNormalizedMessage('100000000000000003', CH_TEXT, authorA, '2026-01-03T23:59:59.999Z', 'No match'),
      makeNormalizedMessage('100000000000000004', otherChannel, authorA, '2026-01-02T12:00:00.000Z', 'hello elsewhere'),
    ]);

    const search = store.getMessagesPage(archiveId, {
      channelId: CH_TEXT,
      search: '  HELLO  ',
      order: 'desc',
    });
    expect(search.totalCount).toBe(2);
    expect(search.messages.map((message) => message.content)).toEqual(['hello second', 'Hello first']);

    const emptySearch = store.getMessagesPage(archiveId, {
      channelId: CH_TEXT,
      search: '   ',
      order: 'desc',
    });
    expect(emptySearch.totalCount).toBe(3);

    const combined = store.getMessagesPage(archiveId, {
      channelId: CH_TEXT,
      search: 'hello',
      authorId: authorA,
      afterMs: Date.parse('2026-01-01T00:00:00.000Z'),
      beforeMs: Date.parse('2026-01-02T23:59:59.999Z'),
      order: 'desc',
    });
    expect(combined.totalCount).toBe(1);
    expect(combined.messages[0]?.content).toBe('Hello first');

    const page = store.getMessagesPage(archiveId, {
      channelId: CH_TEXT,
      afterMs: Date.parse('2026-01-01T00:00:00.000Z'),
      beforeMs: Date.parse('2026-01-03T23:59:59.999Z'),
      offset: 1,
      limit: 1,
      order: 'asc',
    });
    expect(page.totalCount).toBe(3);
    expect(page.messages).toHaveLength(1);
    expect(page.messages[0]?.id).toBe('100000000000000002');
  });

  it('sorts pages consistently in ascending and descending order without duplicates or omissions', () => {
    const store = new ArchiveStore();
    const archiveId = store.createArchive(GUILD_A, 'Guild Alpha', TEST_SESSION_ID);
    store.registerChannel(archiveId, CH_TEXT, 'general');
    store.addMessages(archiveId, [
      makeNormalizedMessage('100000000000000005', CH_TEXT, '1', '2026-01-03T00:00:00.000Z', 'third'),
      makeNormalizedMessage('100000000000000001', CH_TEXT, '1', '2026-01-01T00:00:00.000Z', 'first'),
      makeNormalizedMessage('100000000000000004', CH_TEXT, '1', '2026-01-02T00:00:00.000Z', 'second-b'),
      makeNormalizedMessage('100000000000000003', CH_TEXT, '1', '2026-01-02T00:00:00.000Z', 'second-a'),
      makeNormalizedMessage('100000000000000002', CH_TEXT, '1', '2026-01-01T00:00:00.000Z', 'first-b'),
    ]);

    const collectPages = (order: 'asc' | 'desc') => {
      const ids: string[] = [];
      let offset = 0;
      let hasMore = true;
      while (hasMore) {
        const page = store.getMessagesPage(archiveId, { order, offset, limit: 2 });
        ids.push(...page.messages.map((item) => item.id));
        offset += page.messages.length;
        hasMore = page.hasMore;
      }
      return ids;
    };

    const ascending = collectPages('asc');
    const descending = collectPages('desc');
    expect(ascending).toEqual([
      '100000000000000001',
      '100000000000000002',
      '100000000000000003',
      '100000000000000004',
      '100000000000000005',
    ]);
    expect(descending).toEqual([
      '100000000000000005',
      '100000000000000004',
      '100000000000000003',
      '100000000000000002',
      '100000000000000001',
    ]);
    expect(new Set(ascending).size).toBe(5);
    expect(new Set(descending).size).toBe(5);

    const filteredAsc = store.getMessagesPage(archiveId, {
      channelId: CH_TEXT,
      search: 'second',
      order: 'asc',
      offset: 0,
      limit: 1,
    });
    const filteredDesc = store.getMessagesPage(archiveId, {
      channelId: CH_TEXT,
      search: 'second',
      order: 'desc',
      offset: 0,
      limit: 2,
    });
    expect(filteredAsc.messages.map((item) => item.content)).toEqual(['second-a']);
    expect(filteredAsc.hasMore).toBe(true);
    expect(filteredDesc.messages.map((item) => item.content)).toEqual(['second-b', 'second-a']);
  });
});

describe('Phase 3 API Security — channels & archive endpoints', () => {
  async function setupAuthenticatedApp(options?: { guilds?: Array<{ id: string; name: string }> }) {
    const harness = createHarness({
      guilds: options?.guilds ?? [{ id: GUILD_A, name: 'Guild Alpha' }],
      channels: [makeChannel({ id: CH_TEXT, name: 'general' })],
      fetchMessagesPage: vi.fn().mockResolvedValue([makeMessage(1, CH_TEXT)]),
    });
    const ctx = createAppContext(testConfig, {
      discordService: harness.discordService,
      archiveStore: harness.archiveStore,
      extractionEngine: harness.extractionEngine,
    });
    const boot = await request(ctx.app).get('/api/session/bootstrap').set('Host', '127.0.0.1:3001');
    const cookiePair = (boot.headers['set-cookie'] as string[])[0]!.split(';')[0]!;
    const csrfToken = boot.body.data.csrfToken as string;
    return { ...ctx, ...harness, cookiePair, csrfToken };
  }

  it('rejects unauthenticated and invalid-CSRF requests on channel & archive routes', async () => {
    const { app, cookiePair } = await setupAuthenticatedApp();

    const noSess = await request(app)
      .get(`/api/discord/guilds/${GUILD_A}/channels`)
      .set('Host', '127.0.0.1:3001');
    expect(noSess.status).toBe(401);

    const badCsrf = await request(app)
      .post('/api/archive/start')
      .set('Host', '127.0.0.1:3001')
      .set('Cookie', cookiePair)
      .set('x-dae-client', 'web')
      .set('x-csrf-token', 'wrong')
      .set('Content-Type', 'application/json')
      .send({ guildId: GUILD_A, channelIds: [CH_TEXT], mode: 'all' });
    expect(badCsrf.status).toBe(403);
    expect(badCsrf.body.error.code).toBe('INVALID_CSRF');
  });

  it('rejects invalid guild ID format and prevents cross-guild archive access', async () => {
    const { app, discordService, archiveStore, cookiePair, csrfToken } = await setupAuthenticatedApp();
    const secretToken = 'PHASE3_SECRET_TOKEN.abcdef.1234567890SECRET';
    await discordService.connect(secretToken);

    const badGuild = await request(app)
      .get('/api/discord/guilds/not-a-snowflake/channels')
      .set('Host', '127.0.0.1:3001')
      .set('Cookie', cookiePair);
    expect(badGuild.status).toBe(400);
    expect(badGuild.body.error.code).toBe('INVALID_GUILD_ID');
    expect(JSON.stringify(badGuild.body)).not.toContain(secretToken);

    // Create an archive belonging to GUILD_B (which active bot cannot access)
    const ownerSessionId = cookiePair.slice('dae_session='.length);
    const archiveId = archiveStore.createArchive(GUILD_B, 'Foreign Guild', ownerSessionId);
    await discordService.disconnect();

    const afterDisconnectRes = await request(app)
      .get(`/api/archive/${archiveId}`)
      .set('Host', '127.0.0.1:3001')
      .set('Cookie', cookiePair);
    expect(afterDisconnectRes.status).toBe(200);

    const otherSessionBoot = await request(app)
      .get('/api/session/bootstrap')
      .set('Host', '127.0.0.1:3001');
    const otherCookie = (otherSessionBoot.headers['set-cookie'] as string[])[0]!.split(';')[0]!;
    const otherCsrf = otherSessionBoot.body.data.csrfToken as string;

    const crossSessionRes = await request(app)
      .get(`/api/archive/${archiveId}`)
      .set('Host', '127.0.0.1:3001')
      .set('Cookie', otherCookie);
    expect(crossSessionRes.status).toBe(403);
    expect(crossSessionRes.body.error.code).toBe('ARCHIVE_SESSION_FORBIDDEN');

    const crossDeleteRes = await request(app)
      .delete(`/api/archive/${archiveId}`)
      .set('Host', '127.0.0.1:3001')
      .set('Cookie', otherCookie)
      .set('x-dae-client', 'web')
      .set('x-csrf-token', otherCsrf);
    expect(crossDeleteRes.status).toBe(403);
    expect(crossDeleteRes.body.error.code).toBe('ARCHIVE_SESSION_FORBIDDEN');

    const deleteAfterDisconnect = await request(app)
      .delete(`/api/archive/${archiveId}`)
      .set('Host', '127.0.0.1:3001')
      .set('Cookie', cookiePair)
      .set('x-dae-client', 'web')
      .set('x-csrf-token', csrfToken);
    expect(deleteAfterDisconnect.status).toBe(200);
  });

  it('strictly validates archive pagination query values', async () => {
    const { app, archiveStore, cookiePair } = await setupAuthenticatedApp();
    const ownerSessionId = cookiePair.slice('dae_session='.length);
    const archiveId = archiveStore.createArchive(GUILD_A, 'Guild Alpha', ownerSessionId);
    archiveStore.registerChannel(archiveId, CH_TEXT, 'general');

    for (const query of ['offset=12abc', 'offset=1.5', 'offset=-1', 'limit=0', 'limit=201']) {
      const res = await request(app)
        .get(`/api/archive/${archiveId}?${query}`)
        .set('Host', '127.0.0.1:3001')
        .set('Cookie', cookiePair);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('INVALID_PAGINATION');
    }

    const valid = await request(app)
      .get(`/api/archive/${archiveId}?offset=0&limit=1`)
      .set('Host', '127.0.0.1:3001')
      .set('Cookie', cookiePair);
    expect(valid.status).toBe(200);
    expect(valid.body.data.page.offset).toBe(0);
    expect(valid.body.data.page.limit).toBe(1);

    for (const query of [
      'after=2026-02-30',
      'after=2026-01-03&before=2026-01-02',
      'authorId=not-an-id',
      'order=sideways',
    ]) {
      const res = await request(app)
        .get(`/api/archive/${archiveId}?channelId=${CH_TEXT}&${query}`)
        .set('Host', '127.0.0.1:3001')
        .set('Cookie', cookiePair);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toMatch(/INVALID_(FILTER|DATE_RANGE)/);
    }

    const searchWithoutChannel = await request(app)
      .get(`/api/archive/${archiveId}?search=hello`)
      .set('Host', '127.0.0.1:3001')
      .set('Cookie', cookiePair);
    expect(searchWithoutChannel.status).toBe(400);
    expect(searchWithoutChannel.body.error.code).toBe('INVALID_FILTER');
  });
});
