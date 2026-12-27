import type { NextFunction, Request, Response } from 'express';
import type {
  ApiResponse,
  DiscordChannelsResponse,
  DiscordGuildsResponse,
  DiscordStatusResponse,
} from '@discord-archiver/shared-types';
import type { DiscordBotService } from '../services/discord.service.js';
import type { ChannelDiscoveryService } from '../services/channelDiscovery.service.js';

export function createDiscordController(
  discordService: DiscordBotService,
  discoveryService: ChannelDiscoveryService
) {
  return {
    getStatus(_req: Request, res: Response): void {
      const payload: ApiResponse<DiscordStatusResponse> = {
        success: true,
        data: discordService.getStatus(),
      };
      res.status(200).json(payload);
    },

    async getGuilds(_req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const guilds = await discordService.listGuilds();
        const payload: ApiResponse<DiscordGuildsResponse> = {
          success: true,
          data: {
            guilds,
            fetchedAt: new Date().toISOString(),
          },
        };
        res.status(200).json(payload);
      } catch (err) {
        next(err);
      }
    },

    async getGuildChannels(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const guildId = req.params.guildId ?? '';
        const channels = await discoveryService.discoverGuildChannels(guildId);
        const payload: ApiResponse<DiscordChannelsResponse> = {
          success: true,
          data: channels,
        };
        res.status(200).json(payload);
      } catch (err) {
        next(err);
      }
    },

    async connect(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const body = req.body as { token?: unknown } | undefined;
        const status = await discordService.connect(body?.token);
        const payload: ApiResponse<DiscordStatusResponse> = {
          success: true,
          data: status,
        };
        res.status(200).json(payload);
      } catch (err) {
        next(err);
      }
    },

    async disconnect(_req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const status = await discordService.disconnect();
        const payload: ApiResponse<DiscordStatusResponse> = {
          success: true,
          data: status,
        };
        res.status(200).json(payload);
      } catch (err) {
        next(err);
      }
    },
  };
}
