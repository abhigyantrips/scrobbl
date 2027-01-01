import { createHash } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { MediaItem } from "../../shared/types.js";
import {
  diaryQuerySchema,
  libraryQuerySchema,
  mediaKindSchema,
  musicQuerySchema,
  overviewQuerySchema,
} from "../../shared/validation.js";
import type { ScrobblDatabase } from "../db/index.js";
import { readLocalPoster } from "../posters.js";
import type { AuthGuards } from "../security/auth.js";
import type { MetadataBackfillService } from "../services/backfill.js";
import {
  buildAtomFeed,
  buildJsonFeed,
  resolvePosterUrlForExternal,
} from "../services/feed-builder.js";

export type ReadApiRoutesOptions = {
  db: ScrobblDatabase;
  guards: AuthGuards;
  backfill: MetadataBackfillService;
  defaultTimezone: string;
  publicOrigin?: string;
  postersDir: string;
};

function computeWeakEtag(payload: string): string {
  const hash = createHash("sha256")
    .update(payload, "utf8")
    .digest("hex")
    .slice(0, 16);
  return `W/"${hash}"`;
}

function sendWithEtag(
  request: FastifyRequest,
  reply: FastifyReply,
  serialized: string,
  contentType: string,
): FastifyReply {
  const etag = computeWeakEtag(serialized);
  reply
    .header("ETag", etag)
    .header("Cache-Control", "private, max-age=0, must-revalidate")
    .header("Vary", "Authorization, Cookie");

  const ifNoneMatch = request.headers["if-none-match"];
  if (typeof ifNoneMatch === "string") {
    const candidates = ifNoneMatch.split(",").map((part) => part.trim());
    if (candidates.includes(etag) || candidates.includes("*")) {
      return reply.code(304).send();
    }
  }

  return reply.type(contentType).send(serialized);
}

function resolveOrigin(request: FastifyRequest, publicOrigin?: string): string {
  if (publicOrigin) return publicOrigin.replace(/\/+$/, "");
  return `${request.protocol}://${request.host}`;
}

function resolveItemPosterForRequest(
  item: MediaItem,
  request: FastifyRequest,
  publicOrigin?: string,
): MediaItem {
  if (!request.headers.authorization) return item;
  const resolved = resolvePosterUrlForExternal(
    item.posterUrl,
    resolveOrigin(request, publicOrigin),
  );
  if (resolved === item.posterUrl) return item;
  return { ...item, posterUrl: resolved };
}

export function registerReadApiRoutes(
  app: FastifyInstance,
  options: ReadApiRoutesOptions,
): void {
  const { db, guards, backfill, defaultTimezone, publicOrigin, postersDir } =
    options;

  const isTokenRequest = (request: FastifyRequest): boolean =>
    request.authContext?.kind !== "admin";

  const shouldExcludeIgnored = (request: FastifyRequest): boolean =>
    isTokenRequest(request) ||
    db.getProfileSettings(defaultTimezone).hideIgnoredItems;

  app.get<{ Params: { filename: string } }>(
    "/api/v1/posters/:filename",
    { preHandler: guards.requireRead },
    async (request, reply) => {
      const poster = await readLocalPoster(postersDir, request.params.filename);
      if (!poster) {
        return reply.code(404).send({ error: "Poster not found" });
      }
      const etag = `W/"${createHash("sha256").update(poster.buffer).digest("hex").slice(0, 16)}"`;
      reply
        .header("ETag", etag)
        .header("Cache-Control", "private, max-age=31536000, immutable")
        .header("Vary", "Authorization, Cookie");

      const ifNoneMatch = request.headers["if-none-match"];
      if (typeof ifNoneMatch === "string") {
        const candidates = ifNoneMatch.split(",").map((part) => part.trim());
        if (candidates.includes(etag) || candidates.includes("*")) {
          return reply.code(304).send();
        }
      }

      return reply.type(poster.contentType).send(poster.buffer);
    },
  );

  app.get(
    "/api/v1/now-playing",
    { preHandler: guards.requireRead },
    async (request, reply) => {
      await backfill.ensureIgdbMetadataBackfilled();
      const raw = db.getNowPlaying(Date.now(), {
        excludeIgnored: shouldExcludeIgnored(request),
      });
      backfill.enqueueMissingMusicArtwork({ nowPlaying: raw.music });
      const payload =
        request.headers.authorization && raw.game?.posterUrl
          ? {
              ...raw,
              game: {
                ...raw.game,
                posterUrl: resolvePosterUrlForExternal(
                  raw.game.posterUrl,
                  resolveOrigin(request, publicOrigin),
                ),
              },
            }
          : raw;
      return sendWithEtag(
        request,
        reply,
        JSON.stringify(payload),
        "application/json; charset=utf-8",
      );
    },
  );

  app.get(
    "/api/v1/overview",
    { preHandler: guards.requireRead },
    async (request, reply) => {
      const { range } = overviewQuerySchema.parse(request.query);
      await backfill.ensureReadMetadataBackfilled();
      const raw = db.getOverview(range, defaultTimezone, Date.now(), {
        excludeIgnored: shouldExcludeIgnored(request),
      });
      backfill.enqueueMissingMusicArtwork({
        nowPlaying: raw.nowPlaying,
        topAlbums: raw.musicSnapshot.topAlbums,
        recentListens: raw.musicSnapshot.recentListens,
      });
      const payload = request.headers.authorization
        ? {
            ...raw,
            gameNowPlaying: raw.gameNowPlaying
              ? {
                  ...raw.gameNowPlaying,
                  posterUrl: resolvePosterUrlForExternal(
                    raw.gameNowPlaying.posterUrl,
                    resolveOrigin(request, publicOrigin),
                  ),
                }
              : null,
            recentLogs: raw.recentLogs.map((log) => ({
              ...log,
              item: resolveItemPosterForRequest(log.item, request, publicOrigin),
            })),
            topGames: raw.topGames.map((game) => ({
              ...game,
              item: resolveItemPosterForRequest(
                game.item,
                request,
                publicOrigin,
              ),
            })),
          }
        : raw;
      return sendWithEtag(
        request,
        reply,
        JSON.stringify(payload),
        "application/json; charset=utf-8",
      );
    },
  );

  app.get(
    "/api/v1/diary",
    { preHandler: guards.requireRead },
    async (request, reply) => {
      const query = diaryQuerySchema.parse(request.query);
      await backfill.ensureReadMetadataBackfilled();
      const raw = db.getDiary({
        kind: query.kind,
        tag: query.tag,
        q: query.q,
        from: query.from,
        to: query.to,
        cursor: query.cursor,
        limit: query.limit,
        excludeIgnored: shouldExcludeIgnored(request),
      });
      const payload = request.headers.authorization
        ? {
            ...raw,
            days: raw.days.map((day) => ({
              ...day,
              entries: day.entries.map((entry) => ({
                ...entry,
                item: resolveItemPosterForRequest(
                  entry.item,
                  request,
                  publicOrigin,
                ),
              })),
            })),
          }
        : raw;
      return sendWithEtag(
        request,
        reply,
        JSON.stringify(payload),
        "application/json; charset=utf-8",
      );
    },
  );

  app.get<{ Params: { kind: string } }>(
    "/api/v1/library/:kind",
    { preHandler: guards.requireRead },
    async (request, reply) => {
      const parsedKind = mediaKindSchema.safeParse(request.params.kind);
      if (!parsedKind.success) {
        return reply.code(400).send({ error: "Invalid media kind" });
      }
      const query = libraryQuerySchema.parse(request.query);
      await backfill.ensureReadMetadataBackfilled();
      const raw = db.getLibrary(parsedKind.data, {
        q: query.q,
        tag: query.tag,
        sort: query.sort,
        excludeIgnored: shouldExcludeIgnored(request),
      });
      const payload = request.headers.authorization
        ? {
            ...raw,
            items: raw.items.map((entry) => ({
              ...entry,
              item: resolveItemPosterForRequest(
                entry.item,
                request,
                publicOrigin,
              ),
            })),
          }
        : raw;
      return sendWithEtag(
        request,
        reply,
        JSON.stringify(payload),
        "application/json; charset=utf-8",
      );
    },
  );

  app.get(
    "/api/v1/music",
    { preHandler: guards.requireRead },
    async (request, reply) => {
      const query = musicQuerySchema.parse(request.query);
      const payload = db.getMusicAnalytics(query.range, defaultTimezone, {
        cursor: query.cursor,
        limit: query.limit,
        q: query.q,
        artist: query.artist,
        album: query.album,
        track: query.track,
      });
      backfill.enqueueMissingMusicArtwork({
        nowPlaying: payload.nowPlaying,
        topAlbums: payload.topAlbums,
        recentListens: payload.recentListens,
      });
      return sendWithEtag(
        request,
        reply,
        JSON.stringify(payload),
        "application/json; charset=utf-8",
      );
    },
  );

  app.get<{ Params: { id: string } }>(
    "/api/v1/items/:id",
    { preHandler: guards.requireRead },
    async (request, reply) => {
      await backfill.ensureReadMetadataBackfilled();
      const raw = db.getItemDetail(request.params.id);
      if (!raw || (isTokenRequest(request) && raw.item.ignored)) {
        return reply.code(404).send({ error: "Item not found" });
      }
      const payload = request.headers.authorization
        ? {
            ...raw,
            item: resolveItemPosterForRequest(raw.item, request, publicOrigin),
          }
        : raw;
      return sendWithEtag(
        request,
        reply,
        JSON.stringify(payload),
        "application/json; charset=utf-8",
      );
    },
  );

  app.get(
    "/api/v1/feed.json",
    { preHandler: guards.requireRead },
    async (request, reply) => {
      await backfill.ensureReadMetadataBackfilled();
      const origin = resolveOrigin(request, publicOrigin);
      const profile = db.getProfileSettings(defaultTimezone);
      const logs = db.getRecentLogsForFeed(50, {
        excludeIgnored: shouldExcludeIgnored(request),
      });
      const feed = buildJsonFeed({ origin, profile, logs });
      return sendWithEtag(
        request,
        reply,
        JSON.stringify(feed),
        "application/feed+json; charset=utf-8",
      );
    },
  );

  app.get(
    "/api/v1/feed.xml",
    { preHandler: guards.requireRead },
    async (request, reply) => {
      await backfill.ensureReadMetadataBackfilled();
      const origin = resolveOrigin(request, publicOrigin);
      const profile = db.getProfileSettings(defaultTimezone);
      const logs = db.getRecentLogsForFeed(50, {
        excludeIgnored: shouldExcludeIgnored(request),
      });
      const xml = buildAtomFeed({ origin, profile, logs });
      return sendWithEtag(
        request,
        reply,
        xml,
        "application/atom+xml; charset=utf-8",
      );
    },
  );
}
