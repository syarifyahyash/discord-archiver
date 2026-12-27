import { create } from 'zustand';
import type {
  DiscordGuildSummary,
  DiscordStatusResponse,
} from '@discord-archiver/shared-types';
import {
  connectDiscordBot,
  disconnectDiscordBot,
  fetchDiscordGuilds,
  fetchDiscordStatus,
} from '../services/api';

const DISCONNECTED_STATUS: DiscordStatusResponse = {
  state: 'disconnected',
  bot: null,
  connectedAt: null,
  guildCount: 0,
  lastError: null,
};

interface DiscordState {
  status: DiscordStatusResponse;
  guilds: DiscordGuildSummary[];
  guildsFetchedAt: string | null;
  isSubmitting: boolean;
  isLoadingGuilds: boolean;
  errorMessage: string | null;
  refreshStatus: () => Promise<void>;
  loadGuilds: () => Promise<void>;
  connect: (token: string) => Promise<boolean>;
  disconnect: () => Promise<void>;
  clearError: () => void;
  reset: () => void;
}

export const useDiscordStore = create<DiscordState>((set, get) => ({
  status: DISCONNECTED_STATUS,
  guilds: [],
  guildsFetchedAt: null,
  isSubmitting: false,
  isLoadingGuilds: false,
  errorMessage: null,

  refreshStatus: async () => {
    try {
      const status = await fetchDiscordStatus();
      set({ status, errorMessage: null });
      if (status.state === 'connected') {
        await get().loadGuilds();
      } else {
        set({ guilds: [], guildsFetchedAt: null });
      }
    } catch (err) {
      set({
        errorMessage: err instanceof Error ? err.message : 'Unable to fetch Discord bot status.',
      });
    }
  },

  loadGuilds: async () => {
    set({ isLoadingGuilds: true });
    try {
      const response = await fetchDiscordGuilds();
      set({
        guilds: response.guilds,
        guildsFetchedAt: response.fetchedAt,
        isLoadingGuilds: false,
      });
    } catch (err) {
      set({
        guilds: [],
        guildsFetchedAt: null,
        isLoadingGuilds: false,
        errorMessage: err instanceof Error ? err.message : 'Unable to fetch accessible servers.',
      });
    }
  },

  connect: async (token: string) => {
    if (get().isSubmitting) return false;

    const trimmed = token.trim();
    if (!trimmed) {
      set({ errorMessage: 'Please enter a Discord Bot Token.' });
      return false;
    }

    set({ isSubmitting: true, errorMessage: null });
    try {
      const status = await connectDiscordBot(trimmed);
      set({ status, isSubmitting: false, errorMessage: null });
      await get().loadGuilds();
      return true;
    } catch (err) {
      set({
        status: {
          ...DISCONNECTED_STATUS,
          state: 'error',
        },
        guilds: [],
        guildsFetchedAt: null,
        isSubmitting: false,
        errorMessage: err instanceof Error ? err.message : 'Failed to connect Discord bot.',
      });
      return false;
    }
  },

  disconnect: async () => {
    if (get().isSubmitting) return;
    set({ isSubmitting: true, errorMessage: null });
    try {
      const status = await disconnectDiscordBot();
      set({
        status,
        guilds: [],
        guildsFetchedAt: null,
        isSubmitting: false,
        errorMessage: null,
      });
    } catch (err) {
      set({
        isSubmitting: false,
        errorMessage: err instanceof Error ? err.message : 'Failed to disconnect Discord bot.',
      });
    }
  },

  clearError: () => set({ errorMessage: null }),

  reset: () =>
    set({
      status: DISCONNECTED_STATUS,
      guilds: [],
      guildsFetchedAt: null,
      isSubmitting: false,
      isLoadingGuilds: false,
      errorMessage: null,
    }),
}));
