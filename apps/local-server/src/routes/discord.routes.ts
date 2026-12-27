import { Router } from 'express';
import type { DiscordBotService } from '../services/discord.service.js';
import type { ChannelDiscoveryService } from '../services/channelDiscovery.service.js';
import type { SessionStore } from '../services/session.service.js';
import { createRequireCsrf, createRequireSession } from '../middleware/session.js';
import { createDiscordController } from '../controllers/discord.controller.js';

export function createDiscordRouter(
  discordService: DiscordBotService,
  discoveryService: ChannelDiscoveryService,
  sessionStore: SessionStore
): Router {
  const router = Router();
  const controller = createDiscordController(discordService, discoveryService);
  const requireSession = createRequireSession(sessionStore);
  const requireCsrf = createRequireCsrf(sessionStore);

  router.get('/status', requireSession, controller.getStatus);
  router.get('/guilds', requireSession, controller.getGuilds);
  router.get('/guilds/:guildId/channels', requireSession, controller.getGuildChannels);
  router.post('/connect', requireSession, requireCsrf, controller.connect);
  router.post('/disconnect', requireSession, requireCsrf, controller.disconnect);

  return router;
}
