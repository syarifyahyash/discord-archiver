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
