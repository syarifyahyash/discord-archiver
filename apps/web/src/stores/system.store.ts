import { create } from 'zustand';
import type { ApplicationInfo, HealthStatus } from '@discord-archiver/shared-types';
import { fetchAppInfo, fetchHealth } from '../services/api';

export type BackendConnectionState = 'loading' | 'connected' | 'disconnected' | 'error';

interface SystemState {
  status: BackendConnectionState;
  health: HealthStatus | null;
  info: ApplicationInfo | null;
  errorMessage: string | null;
  lastCheckedAt: Date | null;
  checkBackend: () => Promise<void>;
  reset: () => void;
}

export const useSystemStore = create<SystemState>((set) => ({
  status: 'loading',
  health: null,
  info: null,
  errorMessage: null,
  lastCheckedAt: null,

  checkBackend: async () => {
    set({ status: 'loading', errorMessage: null });
    try {
      const [health, info] = await Promise.all([fetchHealth(), fetchAppInfo()]);
      set({
        status: 'connected',
        health,
        info,
        errorMessage: null,
        lastCheckedAt: new Date(),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to reach local backend.';
      const isNetworkFailure =
        error instanceof TypeError || /failed to fetch|network/i.test(message);

      set({
        status: isNetworkFailure ? 'disconnected' : 'error',
        health: null,
        info: null,
        errorMessage: message,
        lastCheckedAt: new Date(),
      });
    }
  },

  reset: () => {
    set({
      status: 'loading',
      health: null,
      info: null,
      errorMessage: null,
      lastCheckedAt: null,
    });
  },
}));
