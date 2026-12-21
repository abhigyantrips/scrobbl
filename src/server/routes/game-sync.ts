import type { FastifyInstance } from "fastify";
import {
  epicConnectSchema,
  gameSessionWebhookSchema,
} from "../../shared/validation.js";
import type { AuthGuards } from "../auth.js";
import type { ScrobblDatabase } from "../database.js";
import { dateStringToTimestampMs, formatDateInTimezone } from "../dates.js";
import { HttpError } from "../log-metrics.js";
import type { GameSyncService } from "../sync/scheduler.js";

export type GameSyncRoutesOptions = {
  db: ScrobblDatabase;
  guards: AuthGuards;
  gameSync: GameSyncService;
  defaultTimezone: string;
};

export function registerGameSyncRoutes(
  app: FastifyInstance,
  options: GameSyncRoutesOptions,
): void {
  const { db, guards, gameSync, defaultTimezone } = options;

  app.get(
    "/api/sync/status",
    { preHandler: guards.requireAdmin },
    async () => gameSync.getStatus(),
  );

  app.post(
    "/api/sync/steam",
    { preHandler: guards.requireAdmin },
    async () => {
      if (!gameSync.steam.configured) {
        throw new HttpError(
          400,
          "Steam sync is not configured (set STEAM_API_KEY and STEAM_ID)",
        );
      }
      await gameSync.pollSteamLive();
      const result = await gameSync.syncSteam({ full: true });
      return {
        result,
        status: gameSync.getStatus().steam,
      };
    },
  );

  app.post(
    "/api/sync/epic",
    { preHandler: guards.requireAdmin },
    async () => {
      const info = gameSync.epic.getConnectionInfo();
      if (!info.accountId) {
        throw new HttpError(400, "Epic Games is not connected");
      }
      if (info.needsReconnect) {
        throw new HttpError(401, "Epic Games: Reconnect needed");
      }
      try {
        const result = await gameSync.syncEpic();
        return {
          result,
          status: gameSync.getStatus().epic,
        };
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Epic sync failed";
        if (message.includes("Reconnect needed")) {
          throw new HttpError(401, message);
        }
        throw new HttpError(502, message);
      }
    },
  );

  app.post(
    "/api/epic/connect",
    { preHandler: guards.requireAdmin },
    async (request) => {
      const body = epicConnectSchema.parse(request.body);
      try {
        const connection = await gameSync.epic.connectWithCode(
          body.authorizationCode,
        );
        return { ok: true, epic: connection };
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : "Epic authorization code exchange failed";
        throw new HttpError(400, message);
      }
    },
  );

  app.delete(
    "/api/epic/connect",
    { preHandler: guards.requireAdmin },
    async () => {
      gameSync.epic.disconnect();
      return { ok: true, epic: gameSync.epic.getConnectionInfo() };
    },
  );

  app.post(
    "/api/games/session",
    { preHandler: guards.requireScrobble },
    async (request, reply) => {
      const body = gameSessionWebhookSchema.parse(request.body);
      const profile = db.getProfileSettings(defaultTimezone);

      let loggedAt: number;
      let loggedDate: string;
      if (body.loggedAt !== undefined && body.loggedDate !== undefined) {
        loggedAt = body.loggedAt;
        loggedDate = body.loggedDate;
      } else if (body.loggedAt !== undefined) {
        loggedAt = body.loggedAt;
        loggedDate = formatDateInTimezone(loggedAt, profile.timezone);
      } else if (body.loggedDate !== undefined) {
        loggedDate = body.loggedDate;
        loggedAt = dateStringToTimestampMs(loggedDate, profile.timezone);
      } else {
        loggedAt = Date.now();
        loggedDate = formatDateInTimezone(loggedAt, profile.timezone);
      }

      const item = db.upsertMediaItem({
        kind: "game",
        provider: body.provider,
        externalId: body.externalId,
        title: body.title,
        posterUrl: body.posterUrl ?? null,
        year: body.year ?? null,
        metadata: body.metadata ?? null,
      });

      const created = db.createConsumptionLog({
        itemId: item.id,
        kind: "game",
        loggedAt,
        loggedDate,
        durationMinutes: body.durationMinutes,
        progressPercent: null,
        season: null,
        epStart: null,
        epEnd: null,
        pageStart: null,
        pageEnd: null,
        pagesRead: null,
        rating: body.rating ?? null,
        note: body.note?.trim() || null,
        tags: body.tags ?? [],
        source: body.source,
      });

      return reply.code(201).send(created);
    },
  );
}
