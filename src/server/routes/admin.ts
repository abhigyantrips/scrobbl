import type { FastifyInstance } from "fastify";
import pkg from "../../../package.json" with { type: "json" };
import type { CreateTokenResponse } from "../../shared/types.js";
import {
  createTokenSchema,
  updateSettingsSchema,
} from "../../shared/validation.js";
import { generateApiToken, type AuthGuards } from "../security/auth.js";
import type { ScrobblDatabase } from "../db/index.js";
import { formatDateInTimezone, isValidTimezone } from "../dates.js";
import { importSpotifyHistory } from "../importers/spotify.js";
import { HttpError } from "../log-metrics.js";
import type { ArtworkResolver } from "../providers/artwork.js";
import type { MetadataProviders } from "../providers/index.js";

export type AdminRoutesOptions = {
  db: ScrobblDatabase;
  guards: AuthGuards;
  providers: MetadataProviders;
  artwork?: ArtworkResolver;
  defaultTimezone: string;
};

export function registerAdminRoutes(
  app: FastifyInstance,
  options: AdminRoutesOptions,
): void {
  const { db, guards, providers, artwork, defaultTimezone } = options;

  app.get(
    "/api/export",
    { preHandler: guards.requireAdmin },
    async (_request, reply) => {
      const snapshot = db.getExportSnapshot(defaultTimezone);
      const dateStamp = formatDateInTimezone(
        Date.now(),
        snapshot.profile.timezone,
      );
      reply.header(
        "Content-Disposition",
        `attachment; filename="scrobbl-export-${dateStamp}.json"`,
      );
      return snapshot;
    },
  );

  app.get(
    "/api/settings",
    { preHandler: guards.requireAdmin },
    async () => ({
      profile: db.getProfileSettings(defaultTimezone),
      providers: providers.getHealth(),
      ignoredCount: db.countIgnoredMediaItems(),
      instance: {
        version: pkg.version,
        ...db.getInstanceCounts(),
      },
    }),
  );

  app.patch(
    "/api/settings",
    { preHandler: guards.requireAdmin },
    async (request) => {
      const body = updateSettingsSchema.parse(request.body);
      if (body.timezone && !isValidTimezone(body.timezone)) {
        throw new HttpError(400, "Invalid IANA timezone");
      }
      const profile = db.updateProfileSettings(body, defaultTimezone);
      return { profile };
    },
  );

  app.get(
    "/api/tokens",
    { preHandler: guards.requireAdmin },
    async () => ({
      tokens: db.listApiTokens(),
    }),
  );

  app.post(
    "/api/tokens",
    { preHandler: guards.requireAdmin },
    async (request, reply): Promise<CreateTokenResponse> => {
      const body = createTokenSchema.parse(request.body);
      const generated = generateApiToken(body.scope);
      const token = db.createApiTokenRecord({
        label: body.label,
        scope: body.scope,
        tokenHash: generated.hash,
        tokenPrefix: generated.prefix,
      });
      reply.code(201);
      return {
        token,
        rawToken: generated.raw,
      };
    },
  );

  app.delete<{ Params: { id: string } }>(
    "/api/tokens/:id",
    { preHandler: guards.requireAdmin },
    async (request, reply) => {
      const revoked = db.revokeApiToken(request.params.id);
      if (!revoked) {
        return reply.code(404).send({ error: "Token not found or already revoked" });
      }
      return { ok: true, id: request.params.id };
    },
  );

  app.post(
    "/api/import/spotify",
    {
      preHandler: guards.requireAdmin,
      bodyLimit: 50 * 1024 * 1024,
    },
    async (request) =>
      importSpotifyHistory({
        db,
        payload: request.body,
        defaultTimezone,
        artwork,
      }),
  );
}
