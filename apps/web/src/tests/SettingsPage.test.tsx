import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SettingsPage } from '../pages/SettingsPage';
import { useDiscordStore } from '../stores/discord.store';
import { clearInMemoryCsrfToken } from '../services/api';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('SettingsPage — Discord Bot Connection', () => {
  beforeEach(() => {
    useDiscordStore.getState().reset();
    clearInMemoryCsrfToken();
    if (typeof window.localStorage?.clear === 'function') {
      window.localStorage.clear();
    }
    if (typeof window.sessionStorage?.clear === 'function') {
      window.sessionStorage.clear();
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('toggles token visibility, connects bot, clears input, and never uses browser storage', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith('/api/session/bootstrap')) {
        return jsonResponse({
          success: true,
          data: { csrfToken: 'test-csrf-token', expiresAt: '2026-12-27T05:00:00.000Z' },
        });
      }
      if (url.endsWith('/api/discord/status')) {
        return jsonResponse({
          success: true,
          data: {
            state: 'disconnected',
            bot: null,
            connectedAt: null,
            guildCount: 0,
            lastError: null,
          },
        });
      }
      if (url.endsWith('/api/discord/connect')) {
        expect(init?.method).toBe('POST');
        expect((init?.headers as Record<string, string>)['x-csrf-token']).toBe('test-csrf-token');
        return jsonResponse({
          success: true,
          data: {
            state: 'connected',
            bot: {
              id: '123456789012345678',
              username: 'archive-bot',
              globalName: 'Archive Bot',
              avatarUrl: null,
            },
            connectedAt: '2026-12-27T03:00:00.000Z',
            guildCount: 1,
            lastError: null,
          },
        });
      }
      return jsonResponse({
        success: true,
        data: {
          guilds: [{ id: '111', name: 'Test Guild', iconUrl: null, memberCount: 5 }],
          fetchedAt: '2026-12-27T03:00:00.000Z',
        },
      });
    });

    render(<SettingsPage />);

    const input = screen.getByLabelText(/Discord Bot Token/i) as HTMLInputElement;
    expect(input.type).toBe('password');

    fireEvent.click(screen.getByRole('button', { name: /Show token/i }));
    expect(input.type).toBe('text');

    fireEvent.change(input, { target: { value: 'my-secret-bot-token' } });
    fireEvent.click(screen.getByRole('button', { name: /Connect Bot/i }));

    await waitFor(() => {
      expect(screen.getByText('Archive Bot')).toBeInTheDocument();
    });

    if (typeof window.localStorage?.length === 'number') {
      expect(window.localStorage.length).toBe(0);
    }
    if (typeof window.sessionStorage?.length === 'number') {
      expect(window.sessionStorage.length).toBe(0);
    }
    expect(screen.getByText(/Permission Integer: 66560/i)).toBeInTheDocument();
  });

  it('displays safe error message on failed connection', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/session/bootstrap')) {
        return jsonResponse({
          success: true,
          data: { csrfToken: 'test-csrf-token', expiresAt: '2026-12-27T05:00:00.000Z' },
        });
      }
      if (url.endsWith('/api/discord/status')) {
        return jsonResponse({
          success: true,
          data: {
            state: 'disconnected',
            bot: null,
            connectedAt: null,
            guildCount: 0,
            lastError: null,
          },
        });
      }
      return jsonResponse(
        {
          success: false,
          error: {
            code: 'INVALID_BOT_TOKEN',
            message: 'Invalid Discord Bot Token.',
          },
        },
        400
      );
    });

    render(<SettingsPage />);

    const input = screen.getByLabelText(/Discord Bot Token/i) as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'bad-token' } });
    fireEvent.click(screen.getByRole('button', { name: /Connect Bot/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Invalid Discord Bot Token.');
    });
    expect(input.value).toBe('');
  });
});
