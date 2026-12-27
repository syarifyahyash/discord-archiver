import type { NextFunction, Request, Response } from 'express';
import type {
  ApiResponse,
  DiscordGuildsResponse,
  DiscordStatusResponse,
} from '@discord-archiver/shared-types';
import type { DiscordBotService } from '../services/discord.service.js';

export function createDiscordController(discordService: DiscordBotService) {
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
