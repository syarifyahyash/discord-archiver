import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ServersPage } from '../pages/ServersPage';
import { ArchivePage } from '../pages/ArchivePage';
import { ArchiveExplorerPage } from '../pages/ArchiveExplorerPage';
import { useDiscordStore } from '../stores/discord.store';
import { useArchiveStore } from '../stores/archive.store';
import { clearInMemoryCsrfToken } from '../services/api';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function archivePageResponse(
  archiveId: string,
  channelId: string,
  guildName: string,
  content: string
) {
  return jsonResponse({
    success: true,
    data: {
      summary: {
        archiveId,
        guildId: '111111111111111111',
        guildName,
        createdAt: '2026-12-27T04:00:00.000Z',
        updatedAt: '2026-12-27T04:00:01.000Z',
        messageCount: 1,
        channelCount: 1,
        channels: [{ channelId, channelName: 'general', messageCount: 1 }],
      },
      page: {
        archiveId,
        guildId: '111111111111111111',
        guildName,
        totalCount: 1,
        offset: 0,
        limit: 50,
        hasMore: false,
        messages: [
          {
            id: `${archiveId}-${channelId}`,
            channelId,
            guildId: '111111111111111111',
            threadId: null,
            parentChannelId: null,
            author: { id: '555', username: 'alice', displayName: 'Alice', isBot: false },
            content,
            timestamp: '2026-12-27T04:00:00.000Z',
            editedTimestamp: null,
            type: 0,
            reference: null,
            attachments: [],
            embeds: [],
            reactions: [],
          },
        ],
      },
    },
  });
}

const CONNECTED_STATUS = {
  state: 'connected' as const,
  bot: { id: '900', username: 'archive-bot', globalName: 'Archive Bot', avatarUrl: null },
  connectedAt: '2026-12-27T04:00:00.000Z',
  guildCount: 1,
  lastError: null,
};

const GUILDS = [
  { id: '111111111111111111', name: 'Guild Alpha', iconUrl: null, memberCount: 25 },
];

const CHANNELS_RESPONSE = {
  guildId: '111111111111111111',
  accessibleCount: 1,
  inaccessibleCount: 1,
  fetchedAt: '2026-12-27T04:00:00.000Z',
  channels: [
    {
      id: '333333333333333333',
      guildId: '111111111111111111',
      name: 'general',
      type: 'text' as const,
      rawType: 0,
      parentId: null,
      parentName: 'Text Channels',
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
    },
    {
      id: '444444444444444444',
      guildId: '111111111111111111',
      name: 'private-mod',
      type: 'text' as const,
      rawType: 0,
      parentId: null,
      parentName: null,
      position: 1,
      isThread: false,
      isArchived: false,
      permissions: {
        canViewChannel: false,
        canReadHistory: false,
        isAccessible: false,
        supportsHistory: false,
        reason: 'Missing VIEW_CHANNEL permission.',
      },
    },
  ],
};

describe('ServersPage & ArchivePage Phase 3 flows', () => {
  beforeEach(() => {
    useDiscordStore.getState().reset();
    useArchiveStore.getState().reset();
    clearInMemoryCsrfToken();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('ServersPage inspects guild channels and displays accessible/inaccessible indicators', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/session/bootstrap')) {
        return jsonResponse({
          success: true,
          data: { csrfToken: 'csrf-1', expiresAt: '2026-12-27T06:00:00.000Z' },
        });
      }
      if (url.endsWith('/api/discord/status')) {
        return jsonResponse({ success: true, data: CONNECTED_STATUS });
      }
      if (url.endsWith('/api/discord/guilds')) {
        return jsonResponse({
          success: true,
          data: { guilds: GUILDS, fetchedAt: '2026-12-27T04:00:00.000Z' },
        });
      }
      if (url.endsWith('/channels')) {
        return jsonResponse({ success: true, data: CHANNELS_RESPONSE });
      }
      return jsonResponse({ success: false, error: { code: 'NOT_FOUND', message: '404' } }, 404);
    });

    render(<ServersPage />);

    await waitFor(() => {
      expect(screen.getByText('Guild Alpha')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /View Channels/i }));

    await waitFor(() => {
      expect(screen.getByText('general')).toBeInTheDocument();
    });
    expect(screen.getByText('private-mod')).toBeInTheDocument();
    expect(screen.getByText('Missing VIEW_CHANNEL permission.')).toBeInTheDocument();
  });

  it('ArchivePage starts extraction, displays progress, and shows paginated preview', async () => {
    const archiveId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const jobId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/session/bootstrap')) {
        return jsonResponse({
          success: true,
          data: { csrfToken: 'csrf-1', expiresAt: '2026-12-27T06:00:00.000Z' },
        });
      }
      if (url.endsWith('/api/discord/status')) {
        return jsonResponse({ success: true, data: CONNECTED_STATUS });
      }
      if (url.endsWith('/api/discord/guilds')) {
        return jsonResponse({
          success: true,
          data: { guilds: GUILDS, fetchedAt: '2026-12-27T04:00:00.000Z' },
        });
      }
      if (url.endsWith('/channels')) {
        return jsonResponse({ success: true, data: CHANNELS_RESPONSE });
      }
      if (url.endsWith('/api/archive/start')) {
        return jsonResponse(
          {
            success: true,
            data: {
              jobId,
              archiveId,
              guildId: '111111111111111111',
              status: 'completed',
              currentChannelId: null,
              currentChannelName: null,
              fetchedMessages: 1,
              completedChannels: 1,
              totalChannels: 1,
              skippedChannels: 0,
              errors: [],
              startedAt: '2026-12-27T04:00:00.000Z',
              finishedAt: '2026-12-27T04:00:01.000Z',
              rateLimitedUntil: null,
            },
          },
          202
        );
      }
      if (url.includes(`/api/archive/${archiveId}`)) {
        return jsonResponse({
          success: true,
          data: {
            summary: {
              archiveId,
              guildId: '111111111111111111',
              guildName: 'Guild Alpha',
              createdAt: '2026-12-27T04:00:00.000Z',
              updatedAt: '2026-12-27T04:00:01.000Z',
              messageCount: 1,
              channelCount: 1,
              channels: [
                { channelId: '333333333333333333', channelName: 'general', messageCount: 1 },
              ],
            },
            page: {
              archiveId,
              guildId: '111111111111111111',
              guildName: 'Guild Alpha',
              totalCount: 1,
              offset: 0,
              limit: 25,
              hasMore: false,
              messages: [
                {
                  id: '123456789012345678',
                  channelId: '333333333333333333',
                  guildId: '111111111111111111',
                  threadId: null,
                  parentChannelId: null,
                  author: { id: '555', username: 'alice', displayName: 'Alice', isBot: false },
                  content: 'Hello Phase 3!',
                  timestamp: '2026-12-27T04:00:00.000Z',
                  editedTimestamp: null,
                  type: 0,
                  reference: null,
                  attachments: [],
                  embeds: [],
                  reactions: [],
                },
              ],
            },
          },
        });
      }
      return jsonResponse({ success: false, error: { code: 'NOT_FOUND', message: '404' } }, 404);
    });

    render(<ArchivePage />);

    await waitFor(() => {
      expect(screen.getByText('#general')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('#general'));
    fireEvent.click(screen.getByRole('button', { name: /Start Extraction/i }));

    await waitFor(() => {
      expect(screen.getByText('Hello Phase 3!')).toBeInTheDocument();
    });
    expect(screen.getByText('completed')).toBeInTheDocument();
  });

  it('ignores stale archive responses and clears detail when the latest request fails', async () => {
    const archiveA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const archiveB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const channelId = '333333333333333333';
    const archiveRequests = new Map<string, ReturnType<typeof deferred<Response>>>();

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/session/bootstrap')) {
        return jsonResponse({
          success: true,
          data: { csrfToken: 'csrf-race', expiresAt: '2026-12-27T06:00:00.000Z' },
        });
      }
      if (url.endsWith('/api/archive')) {
        return jsonResponse({
          success: true,
          data: [
            {
              archiveId: archiveA,
              guildId: '111111111111111111',
              guildName: 'Guild A',
              createdAt: '2026-12-27T04:00:00.000Z',
              updatedAt: '2026-12-27T04:00:00.000Z',
              messageCount: 1,
              channelCount: 1,
              channels: [{ channelId, channelName: 'general', messageCount: 1 }],
            },
            {
              archiveId: archiveB,
              guildId: '111111111111111111',
              guildName: 'Guild B',
              createdAt: '2026-12-27T04:01:00.000Z',
              updatedAt: '2026-12-27T04:01:00.000Z',
              messageCount: 1,
              channelCount: 1,
              channels: [{ channelId, channelName: 'general', messageCount: 1 }],
            },
          ],
        });
      }
      const match = /\/api\/archive\/([^?]+)/.exec(url);
      if (match) {
        const request = deferred<Response>();
        archiveRequests.set(decodeURIComponent(match[1]!), request);
        return request.promise;
      }
      return jsonResponse({ success: false, error: { code: 'NOT_FOUND', message: '404' } }, 404);
    });

    render(<ArchiveExplorerPage />);
    await waitFor(() => expect(useArchiveStore.getState().archives).toHaveLength(2));

    let firstRequest!: Promise<void>;
    let secondRequest!: Promise<void>;
    act(() => {
      firstRequest = useArchiveStore
        .getState()
        .loadArchivePage(archiveA, 0, 50, undefined, 'asc', { resetDetail: true });
      secondRequest = useArchiveStore
        .getState()
        .loadArchivePage(archiveB, 0, 50, undefined, 'asc', { resetDetail: true });
    });

    await waitFor(() => {
      expect(archiveRequests.has(archiveA)).toBe(true);
      expect(archiveRequests.has(archiveB)).toBe(true);
    });
    await act(async () => {
      archiveRequests.get(archiveA)!.resolve(
        archivePageResponse(archiveA, channelId, 'Guild A', 'stale archive')
      );
      await firstRequest;
    });
    expect(useArchiveStore.getState().isLoadingPage).toBe(true);
    expect(useArchiveStore.getState().archiveSummary).toBeNull();

    await act(async () => {
      archiveRequests.get(archiveB)!.resolve(
        archivePageResponse(archiveB, channelId, 'Guild B', 'current archive')
      );
      await secondRequest;
    });
    expect(useArchiveStore.getState().archiveSummary?.archiveId).toBe(archiveB);
    expect(useArchiveStore.getState().archivePage?.messages[0]?.content).toBe('current archive');

    let failedRequest!: Promise<void>;
    act(() => {
      failedRequest = useArchiveStore
        .getState()
        .loadArchivePage(archiveA, 0, 50, undefined, 'asc', { resetDetail: true });
    });
    await waitFor(() => expect(archiveRequests.has(archiveA)).toBe(true));
    await act(async () => {
      archiveRequests.get(archiveA)!.reject(new Error('Archive failed'));
      await failedRequest;
    });
    expect(useArchiveStore.getState().archiveSummary).toBeNull();
    expect(useArchiveStore.getState().archivePage).toBeNull();
    expect(useArchiveStore.getState().isLoadingPage).toBe(false);
    expect(useArchiveStore.getState().extractionError).toBe('Archive failed');
  });

  it('ignores stale channel responses when a newer channel request completes first', async () => {
    const archiveId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const oldChannel = '333333333333333333';
    const newChannel = '444444444444444444';
    const requests = new Map<string, ReturnType<typeof deferred<Response>>>();

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/session/bootstrap')) {
        return jsonResponse({
          success: true,
          data: { csrfToken: 'csrf-channel', expiresAt: '2026-12-27T06:00:00.000Z' },
        });
      }
      const match = /channelId=([^&]+)/.exec(url);
      if (match) {
        const request = deferred<Response>();
        requests.set(decodeURIComponent(match[1]!), request);
        return request.promise;
      }
      return jsonResponse({ success: false, error: { code: 'NOT_FOUND', message: '404' } }, 404);
    });

    let oldRequest!: Promise<void>;
    let newRequest!: Promise<void>;
    act(() => {
      oldRequest = useArchiveStore
        .getState()
        .loadArchivePage(archiveId, 0, 50, oldChannel, 'asc', { resetDetail: true });
      newRequest = useArchiveStore
        .getState()
        .loadArchivePage(archiveId, 0, 50, newChannel, 'asc', { resetDetail: true });
    });

    await waitFor(() => {
      expect(requests.has(oldChannel)).toBe(true);
      expect(requests.has(newChannel)).toBe(true);
    });
    await act(async () => {
      requests.get(oldChannel)!.resolve(
        archivePageResponse(archiveId, oldChannel, 'Old Channel', 'old channel')
      );
      await oldRequest;
    });
    expect(useArchiveStore.getState().archiveSummary).toBeNull();

    await act(async () => {
      requests.get(newChannel)!.resolve(
        archivePageResponse(archiveId, newChannel, 'New Channel', 'new channel')
      );
      await newRequest;
    });
    expect(useArchiveStore.getState().archivePage?.messages[0]?.channelId).toBe(newChannel);
    expect(useArchiveStore.getState().archivePage?.messages[0]?.content).toBe('new channel');
  });

  it('searches only the active channel and clear filters restores the channel page', async () => {
    const archiveId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
    const channelId = '333333333333333333';
    const requests: string[] = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      requests.push(url);
      if (url.endsWith('/api/session/bootstrap')) {
        return jsonResponse({
          success: true,
          data: { csrfToken: 'csrf-search', expiresAt: '2026-12-27T06:00:00.000Z' },
        });
      }
      if (url.endsWith('/api/archive')) {
        return jsonResponse({
          success: true,
          data: [
            {
              archiveId,
              guildId: '111111111111111111',
              guildName: 'Guild Search',
              createdAt: '2026-12-27T04:00:00.000Z',
              updatedAt: '2026-12-27T04:00:00.000Z',
              messageCount: 2,
              channelCount: 1,
              channels: [{ channelId, channelName: 'general', messageCount: 2 }],
            },
          ],
        });
      }
      if (url.includes(`/api/archive/${archiveId}`)) {
        const parsed = new URL(url, 'http://localhost');
        const content = parsed.searchParams.has('search') ? 'filtered result' : 'all channel messages';
        return archivePageResponse(archiveId, channelId, 'Guild Search', content);
      }
      return jsonResponse({ success: false, error: { code: 'NOT_FOUND', message: '404' } }, 404);
    });

    render(<ArchiveExplorerPage />);
    await waitFor(() => expect(screen.getByText('Guild Search')).toBeInTheDocument());
    fireEvent.click(screen.getByText('Guild Search'));
    await waitFor(() => expect(screen.getByRole('button', { name: /#general/i })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /#general/i }));

    const searchInput = await waitFor(() =>
      screen.getByRole('textbox', { name: 'Message content search' })
    );
    fireEvent.change(searchInput, { target: { value: '  hello  ' } });
    fireEvent.click(screen.getByRole('button', { name: /Apply filters/i }));

    await waitFor(() => expect(screen.getByText('filtered result')).toBeInTheDocument());
    expect(requests.some((url) => url.includes('channelId=333333333333333333') && url.includes('search=hello'))).toBe(
      true
    );

    fireEvent.click(screen.getByRole('button', { name: /Clear filters/i }));
    await waitFor(() => expect(screen.getByText('all channel messages')).toBeInTheDocument());
    expect(requests[requests.length - 1]).toContain(`channelId=${channelId}`);
    expect(requests[requests.length - 1]).not.toContain('search=');
  });

  it('downloads full-archive and selected-channel exports from the viewer', async () => {
    const archiveId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
    const channelId = '333333333333333333';
    const requests: string[] = [];
    const NativeURL = globalThis.URL;
    vi.stubGlobal('URL', {
      createObjectURL: vi.fn(() => 'blob:archive'),
      revokeObjectURL: vi.fn(),
    });
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      requests.push(url);
      if (url.endsWith('/api/session/bootstrap')) {
        return jsonResponse({
          success: true,
          data: { csrfToken: 'csrf-export', expiresAt: '2026-12-27T06:00:00.000Z' },
        });
      }
      if (url.endsWith('/api/archive')) {
        return jsonResponse({
          success: true,
          data: [
            {
              archiveId,
              guildId: '111111111111111111',
              guildName: 'Guild Export',
              createdAt: '2026-12-27T04:00:00.000Z',
              updatedAt: '2026-12-27T04:00:00.000Z',
              messageCount: 1,
              channelCount: 1,
              channels: [{ channelId, channelName: 'general', messageCount: 1 }],
            },
          ],
        });
      }
      if (url.includes('/export/')) {
        return new Response('exported', {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            'Content-Disposition': 'attachment; filename="guild.json"',
          },
        });
      }
      if (url.includes(`/api/archive/${archiveId}`)) {
        return archivePageResponse(archiveId, channelId, 'Guild Export', 'message');
      }
      return jsonResponse({ success: false, error: { code: 'NOT_FOUND', message: '404' } }, 404);
    });

    try {
      render(<ArchiveExplorerPage />);
      await waitFor(() => expect(screen.getByText('Guild Export')).toBeInTheDocument());
      fireEvent.click(screen.getByText('Guild Export'));
      await waitFor(() => expect(screen.getByRole('button', { name: /#general/i })).toBeInTheDocument());

      fireEvent.click(screen.getByRole('button', { name: /Export JSON/i }));
      await waitFor(() =>
        expect(
          requests.some((url) => {
            if (!url.includes('/export/json?')) return false;
            const parsed = new NativeURL(url, 'http://localhost');
            return (
              parsed.searchParams.get('order') === 'desc' &&
              !parsed.searchParams.has('channelId')
            );
          })
        ).toBe(true)
      );

      fireEvent.click(screen.getByRole('button', { name: /#general/i }));
      await waitFor(() => expect(screen.getByRole('combobox', { name: 'Export scope' })).toBeInTheDocument());
      fireEvent.change(screen.getByRole('combobox', { name: 'Export scope' }), {
        target: { value: 'channel' },
      });
      fireEvent.change(screen.getByRole('combobox', { name: 'Sort order' }), {
        target: { value: 'asc' },
      });
      fireEvent.click(screen.getByRole('button', { name: /Export CSV/i }));
      await waitFor(() =>
        expect(
          requests.some((url) => {
            if (!url.includes('/export/csv?')) return false;
            const parsed = new NativeURL(url, 'http://localhost');
            return (
              parsed.searchParams.get('order') === 'asc' &&
              parsed.searchParams.get('channelId') === channelId
            );
          })
        ).toBe(true)
      );

      await waitFor(() =>
        expect(screen.getByRole('button', { name: /Export HTML/i })).toBeEnabled()
      );
      fireEvent.change(screen.getByRole('combobox', { name: 'Export scope' }), {
        target: { value: 'archive' },
      });
      fireEvent.click(screen.getByRole('button', { name: /Export HTML/i }));
      await waitFor(() =>
        expect(
          requests.some((url) => {
            if (!url.includes('/export/html?')) return false;
            const parsed = new NativeURL(url, 'http://localhost');
            return (
              parsed.searchParams.get('order') === 'asc' &&
              !parsed.searchParams.has('channelId')
            );
          })
        ).toBe(true)
      );
    } finally {
      clickSpy.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('sorts archive messages and preserves the selected order across pagination and filters', async () => {
    const archiveId = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
    const channelId = '333333333333333333';
    const requests: string[] = [];
    const summary = {
      archiveId,
      guildId: '111111111111111111',
      guildName: 'Guild Sort',
      createdAt: '2026-12-27T04:00:00.000Z',
      updatedAt: '2026-12-27T04:00:01.000Z',
      messageCount: 5,
      channelCount: 1,
      channels: [{ channelId, channelName: 'general', messageCount: 5 }],
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      requests.push(url);
      if (url.endsWith('/api/session/bootstrap')) {
        return jsonResponse({
          success: true,
          data: { csrfToken: 'csrf-sort', expiresAt: '2026-12-27T06:00:00.000Z' },
        });
      }
      if (url.endsWith('/api/archive')) {
        return jsonResponse({ success: true, data: [summary] });
      }
      if (url.includes(`/api/archive/${archiveId}`)) {
        const parsed = new URL(url, 'http://localhost');
        const order = parsed.searchParams.get('order') ?? 'desc';
        const offset = Number(parsed.searchParams.get('offset') ?? '0');
        const search = parsed.searchParams.get('search');
        const total = search ? 4 : 5;
        const limit = 2;
        const count = Math.max(0, Math.min(limit, total - offset));
        const messages = Array.from({ length: count }, (_, index) => ({
          id: `${archiveId}-${order}-${offset + index}`,
          channelId,
          guildId: '111111111111111111',
          threadId: null,
          parentChannelId: null,
          author: { id: '555', username: 'alice', displayName: 'Alice', isBot: false },
          content: `${search ?? 'message'}-${order}-${offset + index}`,
          timestamp: `2026-12-27T04:0${offset + index}:00.000Z`,
          editedTimestamp: null,
          type: 0,
          reference: null,
          attachments: [],
          embeds: [],
          reactions: [],
        }));
        return jsonResponse({
          success: true,
          data: {
            summary,
            page: {
              archiveId,
              guildId: '111111111111111111',
              guildName: 'Guild Sort',
              totalCount: total,
              offset,
              limit,
              hasMore: offset + messages.length < total,
              messages,
            },
          },
        });
      }
      return jsonResponse({ success: false, error: { code: 'NOT_FOUND', message: '404' } }, 404);
    });

    render(<ArchiveExplorerPage />);
    await waitFor(() => expect(screen.getByText('Guild Sort')).toBeInTheDocument());
    fireEvent.click(screen.getByText('Guild Sort'));
    await waitFor(() => expect(screen.getByText('message-desc-0')).toBeInTheDocument());
    expect(requests[requests.length - 1]).toContain('order=desc');
    expect(requests[requests.length - 1]).toContain('offset=0');
    expect(screen.getByRole('combobox', { name: 'Sort order' })).toHaveValue('desc');

    fireEvent.change(screen.getByRole('combobox', { name: 'Sort order' }), {
      target: { value: 'asc' },
    });
    await waitFor(() => expect(screen.getByText('message-asc-0')).toBeInTheDocument());
    expect(requests[requests.length - 1]).toContain('order=asc');
    expect(requests[requests.length - 1]).toContain('offset=0');

    fireEvent.click(screen.getByRole('button', { name: /Next/i }));
    await waitFor(() => expect(screen.getByText('message-asc-2')).toBeInTheDocument());
    expect(requests[requests.length - 1]).toContain('order=asc');
    expect(requests[requests.length - 1]).toContain('offset=2');

    fireEvent.change(screen.getByRole('combobox', { name: 'Sort order' }), {
      target: { value: 'desc' },
    });
    await waitFor(() => expect(screen.getByText('message-desc-0')).toBeInTheDocument());
    expect(requests[requests.length - 1]).toContain('order=desc');
    expect(requests[requests.length - 1]).toContain('offset=0');

    fireEvent.change(screen.getByRole('combobox', { name: 'Sort order' }), {
      target: { value: 'asc' },
    });
    await waitFor(() => expect(screen.getByText('message-asc-0')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /#general/i }));
    await waitFor(() =>
      expect(
        requests[requests.length - 1]?.includes(`channelId=${channelId}`) &&
          requests[requests.length - 1]?.includes('order=asc')
      ).toBe(true)
    );

    fireEvent.change(screen.getByRole('textbox', { name: 'Message content search' }), {
      target: { value: 'hello' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Apply filters/i }));
    await waitFor(() =>
      expect(
        requests[requests.length - 1]?.includes('search=hello') &&
          requests[requests.length - 1]?.includes('order=asc') &&
          requests[requests.length - 1]?.includes('offset=0')
      ).toBe(true)
    );
    await waitFor(() => expect(screen.getByText('hello-asc-0')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /Next/i }));
    await waitFor(() =>
      expect(
        requests[requests.length - 1]?.includes('search=hello') &&
          requests[requests.length - 1]?.includes('order=asc') &&
          requests[requests.length - 1]?.includes('offset=2')
      ).toBe(true)
    );
  });

  it('ignores stale sorting responses when the order changes quickly', async () => {
    const archiveId = '99999999-9999-4999-8999-999999999999';
    const channelId = '333333333333333333';
    const requests = new Map<string, ReturnType<typeof deferred<Response>>>();

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/session/bootstrap')) {
        return jsonResponse({
          success: true,
          data: { csrfToken: 'csrf-sort-race', expiresAt: '2026-12-27T06:00:00.000Z' },
        });
      }
      const parsed = new URL(url, 'http://localhost');
      const order = parsed.searchParams.get('order') ?? 'desc';
      const request = deferred<Response>();
      requests.set(order, request);
      return request.promise;
    });

    let descendingRequest!: Promise<void>;
    let ascendingRequest!: Promise<void>;
    act(() => {
      descendingRequest = useArchiveStore
        .getState()
        .loadArchivePage(archiveId, 0, 50, undefined, 'desc', { resetDetail: true });
      ascendingRequest = useArchiveStore
        .getState()
        .loadArchivePage(archiveId, 0, 50, undefined, 'asc', { resetDetail: true });
    });
    await waitFor(() => {
      expect(requests.has('desc')).toBe(true);
      expect(requests.has('asc')).toBe(true);
    });

    await act(async () => {
      requests.get('asc')!.resolve(
        archivePageResponse(archiveId, channelId, 'Guild Sort', 'current ascending')
      );
      await ascendingRequest;
    });
    await act(async () => {
      requests.get('desc')!.resolve(
        archivePageResponse(archiveId, channelId, 'Guild Sort', 'stale descending')
      );
      await descendingRequest;
    });
    expect(useArchiveStore.getState().archivePage?.messages[0]?.content).toBe('current ascending');
    expect(useArchiveStore.getState().isLoadingPage).toBe(false);
  });
});
