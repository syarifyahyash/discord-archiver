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
  fetchArchives,
  fetchArchiveJobStatus,
  fetchArchivePage,
  fetchGuildChannels,
  downloadArchiveExport,
  type ArchiveExportFormat,
  startArchiveExtraction,
} from '../services/api';

let archivePageRequestSequence = 0;

export interface ArchiveFilters {
  search?: string;
  authorId?: string;
  afterDate?: string;
  beforeDate?: string;
}

interface ArchiveState {
  archives: ArchiveSummary[];
  isLoadingArchives: boolean;
  archivesError: string | null;
  channelsByGuild: Record<string, DiscordChannelsResponse>;
  loadingChannelsGuildId: string | null;
  channelsError: string | null;
  activeJob: ExtractionJobProgress | null;
  archiveSummary: ArchiveSummary | null;
  archivePage: ArchiveMessagesPage | null;
  activeArchiveFilters: ArchiveFilters;
  isStarting: boolean;
  isCancelling: boolean;
  isLoadingPage: boolean;
  extractionError: string | null;
  exportingFormat: ArchiveExportFormat | null;
  exportError: string | null;
  loadGuildChannels: (guildId: string) => Promise<void>;
  startExtraction: (request: StartExtractionRequest) => Promise<void>;
  pollJobStatus: () => Promise<void>;
  cancelExtraction: () => Promise<void>;
  loadArchives: () => Promise<void>;
  loadArchivePage: (
    archiveId: string,
    offset?: number,
    limit?: number,
    channelId?: string,
    order?: 'asc' | 'desc',
    options?: { resetDetail?: boolean; filters?: ArchiveFilters }
  ) => Promise<void>;
  clearArchiveDetail: () => void;
  exportArchive: (
    format: ArchiveExportFormat,
    channelId?: string,
    order?: 'asc' | 'desc'
  ) => Promise<void>;
  removeArchive: (archiveId: string) => Promise<void>;
  reset: () => void;
}

export const useArchiveStore = create<ArchiveState>((set, get) => ({
  archives: [],
  isLoadingArchives: false,
  archivesError: null,
  channelsByGuild: {},
  loadingChannelsGuildId: null,
  channelsError: null,
  activeJob: null,
  archiveSummary: null,
  archivePage: null,
  activeArchiveFilters: {},
  isStarting: false,
  isCancelling: false,
  isLoadingPage: false,
  extractionError: null,
  exportingFormat: null,
  exportError: null,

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

  loadArchives: async () => {
    set({ isLoadingArchives: true, archivesError: null });
    try {
      const archives = await fetchArchives();
      set({ archives, isLoadingArchives: false });
    } catch (err) {
      set({
        isLoadingArchives: false,
        archivesError: err instanceof Error ? err.message : 'Failed to load archives.',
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
      activeArchiveFilters: {},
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

  loadArchivePage: async (
    archiveId: string,
    offset = 0,
    limit = 25,
    channelId,
    order = 'desc',
    options
  ) => {
    const requestId = ++archivePageRequestSequence;
    set({
      isLoadingPage: true,
      extractionError: null,
      ...(options?.resetDetail ? { archiveSummary: null, archivePage: null } : {}),
      ...(options?.filters ? { activeArchiveFilters: options.filters } : {}),
    });
    try {
      const { summary, page } = await fetchArchivePage(archiveId, {
        offset,
        limit,
        channelId,
        order,
        ...get().activeArchiveFilters,
      });
      if (requestId !== archivePageRequestSequence) return;
      set({
        archiveSummary: summary,
        archivePage: page,
        isLoadingPage: false,
      });
    } catch (err) {
      if (requestId !== archivePageRequestSequence) return;
      set({
        archiveSummary: null,
        archivePage: null,
        isLoadingPage: false,
        extractionError: err instanceof Error ? err.message : 'Failed to load archive page.',
      });
    }
  },

  clearArchiveDetail: () => {
    archivePageRequestSequence += 1;
    set({
      archiveSummary: null,
      archivePage: null,
      activeArchiveFilters: {},
      isLoadingPage: false,
      extractionError: null,
    });
  },

  exportArchive: async (
    format: ArchiveExportFormat,
    channelId?: string,
    order: 'asc' | 'desc' = 'desc'
  ) => {
    const archiveId = get().archiveSummary?.archiveId;
    if (!archiveId || get().exportingFormat) return;
    set({ exportingFormat: format, exportError: null });
    try {
      await downloadArchiveExport(archiveId, format, channelId, order);
      set({ exportingFormat: null });
    } catch (err) {
      set({
        exportingFormat: null,
        exportError: err instanceof Error ? err.message : 'Failed to export archive.',
      });
    }
  },

  removeArchive: async (archiveId: string) => {
    try {
      await deleteArchive(archiveId);
      set({
        archives: get().archives.filter((archive) => archive.archiveId !== archiveId),
        activeJob: null,
        archiveSummary: null,
        archivePage: null,
        activeArchiveFilters: {},
      });
    } catch (err) {
      set({
        extractionError: err instanceof Error ? err.message : 'Failed to delete archive.',
      });
    }
  },

  reset: () => {
    archivePageRequestSequence += 1;
    set({
      archives: [],
      isLoadingArchives: false,
      archivesError: null,
      channelsByGuild: {},
      loadingChannelsGuildId: null,
      channelsError: null,
      activeJob: null,
      archiveSummary: null,
      archivePage: null,
      activeArchiveFilters: {},
      isStarting: false,
      isCancelling: false,
      isLoadingPage: false,
      extractionError: null,
      exportingFormat: null,
      exportError: null,
    });
  },
}));
