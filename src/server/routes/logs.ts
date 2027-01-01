import type { FastifyInstance } from "fastify";
import type {
  IgnoredItemsResponse,
  SearchResponse,
} from "../../shared/types.js";
import {
  createLogSchema,
  ignoreItemSchema,
  searchQuerySchema,
  updateItemSchema,
  updateLogSchema,
} from "../../shared/validation.js";
import type { ScrobblDatabase } from "../db/index.js";
import { HttpError } from "../log-metrics.js";
import { MAX_LOCAL_POSTER_BYTES } from "../posters.js";
import type { AuthGuards } from "../security/auth.js";
import type { ItemService } from "../services/item-service.js";
import type { LogService } from "../services/log-service.js";

export type LogRoutesOptions = {
  db: ScrobblDatabase;
  guards: AuthGuards;
  itemService: ItemService;
  logService: LogService;
};

export function registerLogRoutes(
  app: FastifyInstance,
  options: LogRoutesOptions,
): void {
  const { db, guards, itemService, logService } = options;

  app.get(
    "/api/search",
    { preHandler: guards.requireAdmin },
    async (request): Promise<SearchResponse> => {
      const { kind, q } = searchQuerySchema.parse(request.query);
      return itemService.searchMedia(kind, q);
    },
  );

  app.get<{ Params: { id: string } }>(
    "/api/items/:id/suggest",
    { preHandler: guards.requireAdmin },
    async (request, reply) => {
      const suggestion = db.getItemSuggestion(request.params.id);
      if (!suggestion) {
        return reply.code(404).send({ error: "Item not found" });
      }
      return suggestion;
    },
  );

  app.patch<{ Params: { id: string } }>(
    "/api/items/:id",
    { preHandler: guards.requireAdmin },
    async (request, reply) => {
      const body = updateItemSchema.parse(request.body);
      const updated = await itemService.updateItemOverrides(
        request.params.id,
        body,
      );
      if (!updated) {
        return reply.code(404).send({ error: "Item not found" });
      }
      return updated;
    },
  );

  app.get(
    "/api/ignored-items",
    { preHandler: guards.requireAdmin },
    async (): Promise<IgnoredItemsResponse> => itemService.listIgnoredItems(),
  );

  app.post(
    "/api/ignored-items",
    { preHandler: guards.requireAdmin },
    async (request, reply) => {
      const body = ignoreItemSchema.parse(request.body);
      const result = await itemService.ignoreItem(body);
      if (!result) {
        return reply.code(404).send({ error: "Item not found" });
      }
      return reply.code(result.created ? 201 : 200).send({ item: result.item });
    },
  );

  app.delete<{ Params: { id: string } }>(
    "/api/ignored-items/:id",
    { preHandler: guards.requireAdmin },
    async (request, reply) => {
      const updated = itemService.unignoreItem(request.params.id);
      if (!updated) {
        return reply.code(404).send({ error: "Item not found" });
      }
      return { item: updated };
    },
  );

  app.post<{ Params: { id: string } }>(
    "/api/items/:id/poster",
    {
      preHandler: guards.requireAdmin,
      bodyLimit: MAX_LOCAL_POSTER_BYTES,
    },
    async (request, reply) => {
      if (!Buffer.isBuffer(request.body)) {
        throw new HttpError(
          415,
          "Upload a PNG, JPEG, WebP, GIF, or AVIF image",
        );
      }
      const updated = await itemService.uploadLocalPoster(
        request.params.id,
        request.body,
      );
      if (!updated) {
        return reply.code(404).send({ error: "Item not found" });
      }
      return updated;
    },
  );

  app.post(
    "/api/logs",
    { preHandler: guards.requireAdmin },
    async (request, reply) => {
      const body = createLogSchema.parse(request.body);
      const created = await logService.createLog(body);
      return reply.code(201).send(created);
    },
  );

  app.patch<{ Params: { id: string } }>(
    "/api/logs/:id",
    { preHandler: guards.requireAdmin },
    async (request, reply) => {
      const body = updateLogSchema.parse(request.body);
      const updated = logService.updateLog(request.params.id, body);
      if (!updated) {
        return reply.code(404).send({ error: "Log not found" });
      }
      return updated;
    },
  );

  app.delete<{ Params: { id: string } }>(
    "/api/logs/:id",
    { preHandler: guards.requireAdmin },
    async (request, reply) => {
      const deleted = logService.deleteLog(request.params.id);
      if (!deleted) {
        return reply.code(404).send({ error: "Log not found" });
      }
      return { ok: true, id: request.params.id };
    },
  );
}
