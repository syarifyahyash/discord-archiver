import type {
  ApiResponse,
  ApplicationInfo,
  DiscordGuildsResponse,
  DiscordStatusResponse,
  HealthStatus,
  SessionBootstrap,
} from '@discord-archiver/shared-types';

const API_BASE = '/api';

// Held strictly in module memory — never persisted to localStorage or sessionStorage.
let inMemoryCsrfToken: string | null = null;

export function clearInMemoryCsrfToken(): void {
  inMemoryCsrfToken = null;
}

async function fetchApi<T>(
  path: string,
  options?: { method?: 'GET' | 'POST'; body?: unknown; csrfToken?: string }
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
