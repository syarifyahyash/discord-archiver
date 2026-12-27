import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ServersPage } from '../pages/ServersPage';
import { ArchivePage } from '../pages/ArchivePage';
import { useDiscordStore } from '../stores/discord.store';
import { useArchiveStore } from '../stores/archive.store';
import { clearInMemoryCsrfToken } from '../services/api';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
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
});
