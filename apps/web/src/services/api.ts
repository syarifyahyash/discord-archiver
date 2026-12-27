import type {
  ApiResponse,
  ApplicationInfo,
  ArchiveMessagesPage,
  ArchiveSummary,
  DiscordChannelsResponse,
  DiscordGuildsResponse,
  DiscordStatusResponse,
  ExtractionJobProgress,
  HealthStatus,
  SessionBootstrap,
  StartExtractionRequest,
} from '@discord-archiver/shared-types';

const API_BASE = '/api';
export type ArchiveExportFormat = 'json' | 'csv' | 'html';

// Held strictly in module memory — never persisted to localStorage or sessionStorage.
let inMemoryCsrfToken: string | null = null;

export function clearInMemoryCsrfToken(): void {
  inMemoryCsrfToken = null;
}

async function fetchApi<T>(
  path: string,
  options?: { method?: 'GET' | 'POST' | 'DELETE'; body?: unknown; csrfToken?: string }
): Promise<T> {
  const method = options?.method ?? 'GET';
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'x-dae-client': 'web',
  };

  if (options?.csrfToken) {
    headers['x-csrf-token'] = options.csrfToken;
  }

  let serializedBody: string | undefined;
  if (method === 'POST') {
    headers['Content-Type'] = 'application/json';
    serializedBody = JSON.stringify(options?.body ?? {});
  } else if (method === 'DELETE') {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(`${API_BASE}${path}`, {
    method,
    credentials: 'same-origin',
    headers,
    body: serializedBody,
  });

  const payload = (await response.json()) as ApiResponse<T>;

  if (!response.ok || !payload.success || payload.data === undefined) {
    throw new Error(payload.error?.message ?? `Request failed with status ${response.status}`);
  }

  return payload.data;
}

export async function bootstrapSession(): Promise<SessionBootstrap> {
  const data = await fetchApi<SessionBootstrap>('/session/bootstrap');
  inMemoryCsrfToken = data.csrfToken;
  return data;
}

async function ensureCsrfToken(): Promise<string> {
  if (!inMemoryCsrfToken) {
    const session = await bootstrapSession();
    return session.csrfToken;
  }
  return inMemoryCsrfToken;
}

export function fetchHealth(): Promise<HealthStatus> {
  return fetchApi<HealthStatus>('/health');
}

export function fetchAppInfo(): Promise<ApplicationInfo> {
  return fetchApi<ApplicationInfo>('/info');
}

export async function fetchDiscordStatus(): Promise<DiscordStatusResponse> {
  await ensureCsrfToken();
  return fetchApi<DiscordStatusResponse>('/discord/status');
}

export async function fetchDiscordGuilds(): Promise<DiscordGuildsResponse> {
  await ensureCsrfToken();
  return fetchApi<DiscordGuildsResponse>('/discord/guilds');
}

export async function connectDiscordBot(token: string): Promise<DiscordStatusResponse> {
  const csrfToken = await ensureCsrfToken();
  return fetchApi<DiscordStatusResponse>('/discord/connect', {
    method: 'POST',
    csrfToken,
    body: { token },
  });
}

export async function disconnectDiscordBot(): Promise<DiscordStatusResponse> {
  const csrfToken = await ensureCsrfToken();
  return fetchApi<DiscordStatusResponse>('/discord/disconnect', {
    method: 'POST',
    csrfToken,
    body: {},
  });
}

export async function fetchGuildChannels(guildId: string): Promise<DiscordChannelsResponse> {
  await ensureCsrfToken();
  return fetchApi<DiscordChannelsResponse>(`/discord/guilds/${encodeURIComponent(guildId)}/channels`);
}

export async function startArchiveExtraction(
  request: StartExtractionRequest
): Promise<ExtractionJobProgress> {
  const csrfToken = await ensureCsrfToken();
  return fetchApi<ExtractionJobProgress>('/archive/start', {
    method: 'POST',
    csrfToken,
    body: request,
  });
}

export async function cancelArchiveExtraction(jobId: string): Promise<ExtractionJobProgress> {
  const csrfToken = await ensureCsrfToken();
  return fetchApi<ExtractionJobProgress>('/archive/cancel', {
    method: 'POST',
    csrfToken,
    body: { jobId },
  });
}

export async function fetchArchiveJobStatus(jobId: string): Promise<ExtractionJobProgress> {
  await ensureCsrfToken();
  return fetchApi<ExtractionJobProgress>(`/archive/status/${encodeURIComponent(jobId)}`);
}

export async function fetchArchivePage(
  archiveId: string,
  options?: {
    offset?: number;
    limit?: number;
    channelId?: string;
    order?: 'asc' | 'desc';
    search?: string;
    authorId?: string;
    afterDate?: string;
    beforeDate?: string;
  }
): Promise<{ summary: ArchiveSummary; page: ArchiveMessagesPage }> {
  await ensureCsrfToken();
  const params = new URLSearchParams();
  if (options?.offset !== undefined) params.set('offset', String(options.offset));
  if (options?.limit !== undefined) params.set('limit', String(options.limit));
  if (options?.channelId) params.set('channelId', options.channelId);
  if (options?.order) params.set('order', options.order);
  if (options?.search?.trim()) params.set('search', options.search.trim());
  if (options?.authorId?.trim()) params.set('authorId', options.authorId.trim());
  if (options?.afterDate) params.set('after', options.afterDate);
  if (options?.beforeDate) params.set('before', options.beforeDate);
  const query = params.toString();
  return fetchApi<{ summary: ArchiveSummary; page: ArchiveMessagesPage }>(
    `/archive/${encodeURIComponent(archiveId)}${query ? `?${query}` : ''}`
  );
}

export async function fetchArchives(): Promise<ArchiveSummary[]> {
  await ensureCsrfToken();
  return fetchApi<ArchiveSummary[]>('/archive');
}

export async function deleteArchive(
  archiveId: string
): Promise<{ deleted: true; archiveId: string }> {
  const csrfToken = await ensureCsrfToken();
  return fetchApi<{ deleted: true; archiveId: string }>(
    `/archive/${encodeURIComponent(archiveId)}`,
    {
      method: 'DELETE',
      csrfToken,
    }
  );
}

function filenameFromDisposition(value: string | null, fallback: string): string {
  const encodedMatch = value?.match(/filename\*=UTF-8''([^;]+)/i);
  if (encodedMatch?.[1]) {
    try {
      return decodeURIComponent(encodedMatch[1]);
    } catch {
      // Fall back to the ASCII filename when the extended value is malformed.
    }
  }
  const match = value?.match(/filename="([^"]+)"/i);
  return match?.[1] || fallback;
}

export async function downloadArchiveExport(
  archiveId: string,
  format: ArchiveExportFormat,
  channelId?: string,
  order: 'asc' | 'desc' = 'desc'
): Promise<void> {
  await ensureCsrfToken();
  const params = new URLSearchParams();
  if (channelId) params.set('channelId', channelId);
  params.set('order', order);
  const query = params.toString();
  const response = await fetch(
    `${API_BASE}/archive/${encodeURIComponent(archiveId)}/export/${format}?${query}`,
    {
      credentials: 'same-origin',
      headers: {
        Accept:
          format === 'json'
            ? 'application/json'
            : format === 'csv'
              ? 'text/csv'
              : 'text/html',
        'x-dae-client': 'web',
      },
    }
  );

  if (!response.ok) {
    let message = `Export failed with status ${response.status}`;
    try {
      const payload = (await response.json()) as ApiResponse<never>;
      message = payload.error?.message ?? message;
    } catch {
      // Keep the status-based fallback when the server did not return JSON.
    }
    throw new Error(message);
  }

  const blob = await response.blob();
  const filename = filenameFromDisposition(
    response.headers.get('Content-Disposition'),
    `archive-${archiveId}.${format}`
  );
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(objectUrl);
}
