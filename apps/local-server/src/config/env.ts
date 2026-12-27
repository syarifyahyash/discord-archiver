export interface ServerConfig {
  host: string;
  port: number;
  nodeEnv: 'development' | 'production' | 'test';
  allowedOrigins: string[];
  allowedHosts: string[];
  cookieSecure: boolean;
  appVersion: string;
  serviceName: string;
  webDistPath?: string;
}

const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_PORT = 3001;
const DEFAULT_DEV_ORIGINS = ['http://localhost:5173', 'http://127.0.0.1:5173'];

function parsePort(raw: string | undefined): number {
  if (!raw) return DEFAULT_PORT;
  const parsed = Number.parseInt(raw, 10);
  if (Number.isNaN(parsed) || parsed < 1 || parsed > 65535) {
    throw new Error(`Invalid PORT value: "${raw}". Expected an integer between 1 and 65535.`);
  }
  return parsed;
}

function parseNodeEnv(raw: string | undefined): ServerConfig['nodeEnv'] {
  if (raw === 'production') return 'production';
  if (raw === 'test') return 'test';
  return 'development';
}

function parseOrigins(
  raw: string | undefined,
  port: number,
  nodeEnv: ServerConfig['nodeEnv']
): string[] {
  const fromEnv = raw
    ? raw
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean)
    : nodeEnv === 'production'
      ? []
      : DEFAULT_DEV_ORIGINS;

  const sameOriginDefaults = [`http://127.0.0.1:${port}`, `http://localhost:${port}`];
  return Array.from(new Set([...fromEnv, ...sameOriginDefaults]));
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const host = (env.HOST ?? DEFAULT_HOST).trim();

  // Strictly enforce loopback-only binding.
  if (host !== '127.0.0.1') {
    throw new Error(
      `Security policy violation: HOST must be "127.0.0.1" (received "${host}"). Binding to non-loopback addresses is forbidden.`
    );
  }

  const port = parsePort(env.PORT);
  const nodeEnv = parseNodeEnv(env.NODE_ENV);
  const allowedOrigins = parseOrigins(env.ALLOWED_ORIGINS, port, nodeEnv);
  const allowedHosts = ['127.0.0.1', 'localhost'];

  const cookieSecure = env.COOKIE_SECURE === 'true';

  return {
    host,
    port,
    nodeEnv,
    allowedOrigins,
    allowedHosts,
    cookieSecure,
    appVersion: '0.1.0',
    serviceName: 'discord-archive-local-server',
  };
}
