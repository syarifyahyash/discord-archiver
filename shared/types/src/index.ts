export interface ApiError {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: ApiError;
}

export interface HealthStatus {
  status: 'ok';
  service: string;
  version: string;
  timestamp: string;
  uptimeSeconds: number;
}

export interface ApplicationInfo {
  name: string;
  version: string;
  phase: string;
  mode: 'local-first';
  architecture: 'byob-local-backend';
  environment: string;
}

export interface SessionBootstrap {
  csrfToken: string;
  expiresAt: string;
}

export type DiscordConnectionState = 'disconnected' | 'connecting' | 'connected' | 'error';

export interface DiscordBotInfo {
  id: string;
  username: string;
  globalName: string | null;
  avatarUrl: string | null;
}

export interface DiscordGuildSummary {
  id: string;
  name: string;
  iconUrl: string | null;
  memberCount: number | null;
}

export interface DiscordStatusResponse {
  state: DiscordConnectionState;
  bot: DiscordBotInfo | null;
  connectedAt: string | null;
  guildCount: number;
  lastError: ApiError | null;
}

export interface DiscordGuildsResponse {
  guilds: DiscordGuildSummary[];
  fetchedAt: string;
}
