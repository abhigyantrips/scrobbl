import Fastify, { LogController, type FastifyInstance } from "fastify";
import cookie from "@fastify/cookie";
import rateLimit from "@fastify/rate-limit";
import staticPlugin from "@fastify/static";
import { existsSync } from "node:fs";
import { extname, resolve } from "node:path";
import { z } from "zod";
import type { HealthResponse } from "../shared/types.js";
import type { TrustProxyConfig } from "./config.js";
import { ScrobblDatabase } from "./db/index.js";
import { HttpError } from "./log-metrics.js";
import { defaultMigrationsFolder, defaultStaticRoot } from "./paths.js";
import {
  createAuthGuards,
  type AuthGuards,
} from "./security/auth.js";
import { registerAuthRoutes } from "./routes/auth.js";
import { registerLogRoutes } from "./routes/logs.js";
import { registerReadApiRoutes } from "./routes/read-api.js";
import { registerAdminRoutes } from "./routes/admin.js";
import { registerListenBrainzRoutes } from "./routes/listenbrainz.js";
import { registerGameSyncRoutes } from "./routes/game-sync.js";
import {
  createMetadataProviders,
  type MetadataProviders,
  type ProvidersConfig,
} from "./providers/index.js";
import {
  createArtworkResolver,
  type ArtworkResolver,
} from "./providers/artwork.js";
import {
  createGameSyncService,
  type GameSyncConfig,
  type GameSyncService,
} from "./sync/scheduler.js";
import { resolveTimezone } from "./dates.js";
import {
  ALLOWED_POSTER_MIME_TYPES,
  getPostersDir,
  MAX_LOCAL_POSTER_BYTES,
} from "./posters.js";
import { createMetadataBackfillService } from "./services/backfill.js";
import { createItemService } from "./services/item-service.js";
import { createLogService } from "./services/log-service.js";

export type AppOptions = {
  databasePath: string;
  migrationsFolder?: string;
  adminPassword: string;
  sessionSecret: string;
  publicOrigin?: string;
  trustProxy?: TrustProxyConfig;
  timezone?: string;
  providers?: ProvidersConfig;
  gameSync?: GameSyncConfig;
  enableArtworkLookup?: boolean;
  logger?: boolean;
  serveStatic?: boolean;
  staticRoot?: string;
};

declare module "fastify" {
  interface FastifyInstance {
    scrobblDb: ScrobblDatabase;
    authGuards: AuthGuards;
    providers: MetadataProviders;
    artwork: ArtworkResolver;
    gameSync: GameSyncService;
  }
}

export async function buildApp(options: AppOptions): Promise<FastifyInstance> {
  if (options.adminPassword.length < 12) {
    throw new Error("ADMIN_PASSWORD must contain at least 12 characters");
  }
  if (options.sessionSecret.length < 32) {
    throw new Error("SESSION_SECRET must contain at least 32 characters");
  }

  const db = new ScrobblDatabase(
    options.databasePath,
    options.migrationsFolder ?? defaultMigrationsFolder(),
  );
  const postersDir = getPostersDir(options.databasePath);
  const defaultTimezone = resolveTimezone(options.timezone);

  const app = Fastify({
    logger: options.logger ?? false,
    logController: new LogController({ disableRequestLogging: true }),
    trustProxy: options.trustProxy ?? false,
    bodyLimit: 1_048_576,
    requestTimeout: 15_000,
    connectionTimeout: 10_000,
    keepAliveTimeout: 5_000,
  });

  const guards = createAuthGuards(db, {
    publicOrigin: options.publicOrigin,
  });
  const providers = createMetadataProviders({
    ...options.providers,
    logger: app.log.child({ component: "providers" }),
  });
  const artwork = createArtworkResolver({
    db,
    apiContact: options.providers?.apiContact,
    fetchImpl: options.providers?.fetchImpl,
    enabled: options.enableArtworkLookup ?? true,
    logger: app.log.child({ component: "artwork" }),
  });
  const gameSync = createGameSyncService({
    db,
    igdb: providers.igdb,
    sessionSecret: options.sessionSecret,
    defaultTimezone,
    logger: app.log.child({ component: "game-sync" }),
    config: {
      ...options.gameSync,
      fetchImpl: options.gameSync?.fetchImpl ?? options.providers?.fetchImpl,
    },
  });

  const itemService = createItemService({
    db,
    providers,
    postersDir,
    logger: app.log.child({ component: "items" }),
  });
  const logService = createLogService({
    db,
    providers,
    defaultTimezone,
  });
  const backfill = createMetadataBackfillService({
    db,
    igdb: providers.igdb,
    anilist: providers.anilist,
    artwork,
    logger: app.log.child({ component: "backfill" }),
  });

  app.decorate("scrobblDb", db);
  app.decorate("authGuards", guards);
  app.decorate("providers", providers);
  app.decorate("artwork", artwork);
  app.decorate("gameSync", gameSync);

  try {
    await app.register(cookie, { secret: options.sessionSecret });
    app.addContentTypeParser(
      [...ALLOWED_POSTER_MIME_TYPES],
      { parseAs: "buffer", bodyLimit: MAX_LOCAL_POSTER_BYTES },
      (_request, body, done) => {
        done(null, body);
      },
    );
    await app.register(rateLimit, {
      global: false,
      max: 120,
      timeWindow: "1 minute",
    });

    app.addHook("onSend", async (request, reply) => {
      reply
        .header("X-Content-Type-Options", "nosniff")
        .header("Referrer-Policy", "same-origin");

      const pathname = request.url.split("?")[0];
      if (
        pathname.startsWith("/api/") ||
        pathname.startsWith("/apis/") ||
        pathname.startsWith("/1/")
      ) {
        if (!reply.getHeader("cache-control")) {
          reply.header("Cache-Control", "no-store");
        }
      } else if (pathname !== "/health") {
        reply.header(
          "Content-Security-Policy",
          "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
        );
      }
    });

    app.setErrorHandler((error, request, reply) => {
      if (error instanceof z.ZodError) {
        return reply
          .code(400)
          .send({ error: error.issues[0]?.message || "Invalid request" });
      }
      const message = error instanceof Error ? error.message : "";
      if (message.includes("UNIQUE constraint")) {
        return reply.code(409).send({ error: "Record already exists" });
      }
      if (message.includes("FOREIGN KEY")) {
        return reply.code(404).send({ error: "Referenced record not found" });
      }
      if (
        error &&
        typeof error === "object" &&
        "statusCode" in error &&
        typeof error.statusCode === "number" &&
        error.statusCode < 500
      ) {
        return reply.code(error.statusCode).send({
          error:
            error.statusCode === 429
              ? "Too many attempts. Please try again later."
              : message || "Invalid request",
        });
      }
      if (error instanceof HttpError && error.statusCode >= 500) {
        request.log.error(
          {
            err: error,
            operation: request.routeOptions.url,
            statusCode: error.statusCode,
          },
          "Upstream or service error",
        );
        return reply.code(error.statusCode).send({
          error: error.message || "Internal server error",
        });
      }
      const statusCode =
        error &&
        typeof error === "object" &&
        "statusCode" in error &&
        typeof error.statusCode === "number" &&
        error.statusCode >= 500 &&
        error.statusCode < 600
          ? error.statusCode
          : 500;
      request.log.error(
        {
          err: error,
          operation: request.routeOptions.url,
          statusCode,
        },
        "Unhandled request error",
      );
      return reply.code(statusCode).send({
        error:
          statusCode === 503
            ? "Service is temporarily unavailable"
            : "Internal server error",
      });
    });

    app.get("/health", async (_request, reply) => {
      try {
        if (!db.ping()) {
          return reply.code(503).send({ ok: false, db: "error" });
        }
      } catch {
        return reply.code(503).send({ ok: false, db: "error" });
      }
      const payload: HealthResponse = {
        ok: true,
        db: "ok",
        uptimeSec: Math.floor(process.uptime()),
      };
      return reply.send(payload);
    });

    registerAuthRoutes(app, {
      adminPassword: options.adminPassword,
      publicOrigin: options.publicOrigin,
      guards,
    });

    registerLogRoutes(app, {
      db,
      guards,
      itemService,
      logService,
    });

    registerReadApiRoutes(app, {
      db,
      guards,
      backfill,
      defaultTimezone,
      publicOrigin: options.publicOrigin,
      postersDir,
    });

    registerAdminRoutes(app, {
      db,
      guards,
      providers,
      artwork,
      defaultTimezone,
    });

    registerListenBrainzRoutes(app, {
      db,
      guards,
      artwork,
      defaultTimezone,
    });

    registerGameSyncRoutes(app, {
      db,
      guards,
      gameSync,
      defaultTimezone,
    });

    if (options.gameSync?.enableScheduler) {
      gameSync.start();
    }

    if (options.serveStatic !== false) {
      const staticRoot = options.staticRoot
        ? resolve(options.staticRoot)
        : defaultStaticRoot();
      if (existsSync(staticRoot)) {
        await app.register(staticPlugin, {
          root: staticRoot,
          maxAge: "1h",
          index: ["index.html"],
        });

        app.setNotFoundHandler((request, reply) => {
          const pathname = request.url.split("?")[0];
          if (
            pathname.startsWith("/api/") ||
            pathname.startsWith("/apis/") ||
            pathname.startsWith("/1/")
          ) {
            return reply.code(404).send({ error: "Not found" });
          }
          if (
            (request.method === "GET" || request.method === "HEAD") &&
            !extname(pathname)
          ) {
            return reply.sendFile("index.html", { maxAge: 0 });
          }
          return reply.code(404).send("Not found");
        });
      }
    } else {
      app.setNotFoundHandler((request, reply) => {
        const pathname = request.url.split("?")[0];
        if (
          pathname.startsWith("/api/") ||
          pathname.startsWith("/apis/") ||
          pathname.startsWith("/1/")
        ) {
          return reply.code(404).send({ error: "Not found" });
        }
        return reply.code(404).send("Not found");
      });
    }

    app.addHook("onClose", async () => {
      gameSync.stop();
      artwork.cancelPending();
      await artwork.whenIdle();
      db.close();
    });

    return app;
  } catch (error) {
    db.close();
    throw error;
  }
}
