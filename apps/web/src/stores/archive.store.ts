import { create } from 'zustand';
import type {
  ArchiveMessagesPage,
  ArchiveSummary,
  DiscordChannelsResponse,
  ExtractionJobProgress,
  StartExtractionRequest,
} from '@discord-archiver/shared-types';
import {
  cancelArchiveExtraction,
  deleteArchive,
  fetchArchiveJobStatus,
  fetchArchivePage,
  fetchGuildChannels,
  startArchiveExtraction,
} from '../services/api';

interface ArchiveState {
  channelsByGuild: Record<string, DiscordChannelsResponse>;
  loadingChannelsGuildId: string | null;
  channelsError: string | null;
  activeJob: ExtractionJobProgress | null;
  archiveSummary: ArchiveSummary | null;
  archivePage: ArchiveMessagesPage | null;
  isStarting: boolean;
  isCancelling: boolean;
  isLoadingPage: boolean;
  extractionError: string | null;
  loadGuildChannels: (guildId: string) => Promise<void>;
  startExtraction: (request: StartExtractionRequest) => Promise<void>;
  pollJobStatus: () => Promise<void>;
  cancelExtraction: () => Promise<void>;
  loadArchivePage: (archiveId: string, offset?: number, limit?: number) => Promise<void>;
  removeArchive: (archiveId: string) => Promise<void>;
  reset: () => void;
}

export const useArchiveStore = create<ArchiveState>((set, get) => ({
  channelsByGuild: {},
  loadingChannelsGuildId: null,
  channelsError: null,
  activeJob: null,
  archiveSummary: null,
  archivePage: null,
  isStarting: false,
  isCancelling: false,
  isLoadingPage: false,
  extractionError: null,

  loadGuildChannels: async (guildId: string) => {
    set({ loadingChannelsGuildId: guildId, channelsError: null });
    try {
      const response = await fetchGuildChannels(guildId);
      set((state) => ({
        channelsByGuild: {
          ...state.channelsByGuild,
          [guildId]: response,
        },
        loadingChannelsGuildId: null,
      }));
    } catch (err) {
      set({
        loadingChannelsGuildId: null,
        channelsError: err instanceof Error ? err.message : 'Unable to load guild channels.',
      });
    }
  },

  startExtraction: async (request: StartExtractionRequest) => {
    if (get().isStarting) return;
    set({
      isStarting: true,
      extractionError: null,
      archiveSummary: null,
      archivePage: null,
    });
    try {
      const job = await startArchiveExtraction(request);
      set({ activeJob: job, isStarting: false });
      await get().loadArchivePage(job.archiveId, 0, 25);
    } catch (err) {
      set({
        isStarting: false,
        extractionError: err instanceof Error ? err.message : 'Failed to start extraction.',
      });
    }
  },

  pollJobStatus: async () => {
    const job = get().activeJob;
    if (!job) return;
    try {
      const updated = await fetchArchiveJobStatus(job.jobId);
      set({ activeJob: updated });
      await get().loadArchivePage(updated.archiveId, 0, 25);
    } catch (err) {
      set({
        extractionError: err instanceof Error ? err.message : 'Failed to poll extraction status.',
      });
    }
  },

  cancelExtraction: async () => {
    const job = get().activeJob;
    if (!job || get().isCancelling) return;
    set({ isCancelling: true });
    try {
      const updated = await cancelArchiveExtraction(job.jobId);
      set({ activeJob: updated, isCancelling: false });
      await get().loadArchivePage(updated.archiveId, 0, 25);
    } catch (err) {
      set({
        isCancelling: false,
        extractionError: err instanceof Error ? err.message : 'Failed to cancel extraction.',
      });
    }
  },

  loadArchivePage: async (archiveId: string, offset = 0, limit = 25) => {
    set({ isLoadingPage: true });
    try {
      const { summary, page } = await fetchArchivePage(archiveId, { offset, limit });
      set({
        archiveSummary: summary,
        archivePage: page,
        isLoadingPage: false,
      });
    } catch (err) {
      set({
        isLoadingPage: false,
        extractionError: err instanceof Error ? err.message : 'Failed to load archive page.',
      });
    }
  },

  removeArchive: async (archiveId: string) => {
    try {
      await deleteArchive(archiveId);
      set({
        activeJob: null,
        archiveSummary: null,
        archivePage: null,
      });
    } catch (err) {
      set({
        extractionError: err instanceof Error ? err.message : 'Failed to delete archive.',
      });
    }
  },

  reset: () =>
    set({
      channelsByGuild: {},
      loadingChannelsGuildId: null,
      channelsError: null,
      activeJob: null,
      archiveSummary: null,
      archivePage: null,
      isStarting: false,
      isCancelling: false,
      isLoadingPage: false,
      extractionError: null,
    }),
}));
