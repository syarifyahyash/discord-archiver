import type { ApiResponse, ApplicationInfo, HealthStatus } from '@discord-archiver/shared-types';

const API_BASE = '/api';

async function fetchApi<T>(path: string): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      'x-dae-client': 'web',
    },
  });

  const payload = (await response.json()) as ApiResponse<T>;

  if (!response.ok || !payload.success || payload.data === undefined) {
    throw new Error(payload.error?.message ?? `Request failed with status ${response.status}`);
  }

  return payload.data;
}

export function fetchHealth(): Promise<HealthStatus> {
  return fetchApi<HealthStatus>('/health');
}

export function fetchAppInfo(): Promise<ApplicationInfo> {
  return fetchApi<ApplicationInfo>('/info');
}
