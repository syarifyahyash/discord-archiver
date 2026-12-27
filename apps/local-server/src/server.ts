import { loadConfig } from './config/env.js';
import { createAppContext } from './app.js';

const config = loadConfig();
const { app, sessionStore, discordService } = createAppContext(config);

const server = app.listen(config.port, config.host, () => {
  console.log(
    `[local-server] ${config.serviceName} v${config.appVersion} listening on http://${config.host}:${config.port} (${config.nodeEnv})`
  );
});

async function shutdown(signal: string): Promise<void> {
  console.log(`[local-server] Received ${signal}, shutting down gracefully...`);
  await discordService.shutdown();
  sessionStore.clearAll();
  server.close(() => {
    process.exit(0);
  });
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
