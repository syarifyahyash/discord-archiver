import { loadConfig } from './config/env.js';
import { createApp } from './app.js';

const config = loadConfig();
const app = createApp(config);

const server = app.listen(config.port, config.host, () => {
  console.log(
    `[local-server] ${config.serviceName} v${config.appVersion} listening on http://${config.host}:${config.port} (${config.nodeEnv})`
  );
});

function shutdown(signal: string): void {
  console.log(`[local-server] Received ${signal}, shutting down gracefully...`);
  server.close(() => {
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
