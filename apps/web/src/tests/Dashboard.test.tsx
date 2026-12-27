import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { useSystemStore } from '../stores/system.store';

describe('Dashboard & backend connection status', () => {
  beforeEach(() => {
    useSystemStore.getState().reset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows loading state while checking local backend health', () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      () => new Promise<Response>(() => {})
    );

    render(<App />);

    expect(screen.getAllByText(/Checking Backend/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/Contacting the local backend service/i)).toBeInTheDocument();
  });

  it('shows connected state when health and info requests succeed', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/health')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              status: 'ok',
              service: 'discord-archive-local-server',
              version: '0.1.0',
              timestamp: '2026-12-27T02:00:00.000Z',
              uptimeSeconds: 42,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            name: 'Discord Archive Explorer',
            version: '0.1.0',
            phase: 'Phase 1 — Monorepo Foundation',
            mode: 'local-first',
            architecture: 'byob-local-backend',
            environment: 'development',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    render(<App />);

    await waitFor(() => {
      expect(screen.getAllByText(/Backend Connected/i).length).toBeGreaterThan(0);
    });
    expect(screen.getByText('discord-archive-local-server')).toBeInTheDocument();
    expect(screen.getByText('42s')).toBeInTheDocument();
  });

  it('shows disconnected state when health check fails with a network error', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));

    render(<App />);

    await waitFor(() => {
      expect(screen.getAllByText(/Backend Disconnected/i).length).toBeGreaterThan(0);
    });
    expect(screen.getByText(/Local backend is not reachable/i)).toBeInTheDocument();
  });
});
