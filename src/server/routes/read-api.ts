import { createHash } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type {
  ConsumptionLogWithItem,
  MediaItem,
  MusicListenItem,
  MusicNowPlayingInfo,
  RankedMusicStat,
} from "../../shared/types.js";
import {
  diaryQuerySchema,
  libraryQuerySchema,
  mediaKindSchema,
  musicQuerySchema,
  overviewQuerySchema,
} from "../../shared/validation.js";
import type { AuthGuards } from "../auth.js";
import type { ScrobblDatabase } from "../database.js";
import { LOCAL_POSTER_URL_PREFIX, readLocalPoster } from "../posters.js";
import type { AniListProvider } from "../providers/anilist.js";
import type {
  ArtworkLookupInput,
  ArtworkResolver,
} from "../providers/artwork.js";
import type { IgdbProvider } from "../providers/igdb.js";

const IGDB_BACKFILL_RETRY_COOLDOWN_MS = 15 * 60 * 1000;
const ANILIST_BACKFILL_RETRY_COOLDOWN_MS = 15 * 60 * 1000;
const READ_ARTWORK_BACKFILL_LIMIT = 40;

export type ReadApiRoutesOptions = {
  db: ScrobblDatabase;
  guards: AuthGuards;
  igdb?: IgdbProvider;
  anilist?: AniListProvider;
  artwork?: ArtworkResolver;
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

function formatDuration(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  const hrLabel = hours === 1 ? "Hr" : "Hrs";
  const minLabel = mins === 1 ? "Min" : "Mins";
  if (hours > 0 && mins > 0) return `${hours} ${hrLabel} ${mins} ${minLabel}`;
  if (hours > 0) return `${hours} ${hrLabel}`;
  return `${mins} ${minLabel}`;
}

function formatLogBadge(log: ConsumptionLogWithItem): string {
  switch (log.kind) {
    case "movie": {
      const parts: string[] = [];
      if (log.progressPercent != null) parts.push(`${log.progressPercent}%`);
      if (log.durationMinutes != null)
        parts.push(formatDuration(log.durationMinutes));
      return parts.join(" · ") || "Watched";
    }
    case "tv": {
      const s = `S${String(log.season ?? 1).padStart(2, "0")}`;
      const start = log.epStart ?? 1;
      const end = log.epEnd ?? start;
      const ep =
        end > start
          ? `E${String(start).padStart(2, "0")}–E${String(end).padStart(2, "0")}`
          : `E${String(start).padStart(2, "0")}`;
      return `${s} ${ep}`;
    }
    case "anime": {
      const start = log.epStart ?? 1;
      const end = log.epEnd ?? start;
      return end > start ? `Ep ${start}–${end}` : `Ep ${start}`;
    }
    case "game":
      return log.durationMinutes != null
        ? formatDuration(log.durationMinutes)
        : "Played";
    case "book": {
      if (log.pageStart != null && log.pageEnd != null) {
        const count = log.pagesRead ?? log.pageEnd - log.pageStart + 1;
        return `p. ${log.pageStart}–${log.pageEnd} (${count}p)`;
      }
      if (log.pagesRead != null) return `${log.pagesRead} pages`;
      if (log.progressPercent != null) return `${log.progressPercent}%`;
      return "Read";
    }
  }
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function resolveOrigin(request: FastifyRequest, publicOrigin?: string): string {
  if (publicOrigin) return publicOrigin.replace(/\/+$/, "");
  return `${request.protocol}://${request.host}`;
}

function resolvePosterUrlForExternal(
  posterUrl: string | null,
  origin: string,
): string | null {
  if (!posterUrl) return null;
  if (posterUrl.startsWith(LOCAL_POSTER_URL_PREFIX)) {
    return `${origin}${posterUrl}`;
  }
  return posterUrl;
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
  const {
    db,
    guards,
    igdb,
    anilist,
    artwork,
    defaultTimezone,
    publicOrigin,
    postersDir,
  } = options;

  const enqueueMissingMusicArtwork = (sources: {
    nowPlaying?: MusicNowPlayingInfo | null;
    topAlbums?: RankedMusicStat[];
    recentListens?: MusicListenItem[];
  }): void => {
    if (!artwork) return;
    const candidates = new Map<string, ArtworkLookupInput>();
    const addCandidate = (
      artistName: string | undefined,
      albumName: string | null | undefined,
      releaseMbid?: string | null,
    ) => {
      if (candidates.size >= READ_ARTWORK_BACKFILL_LIMIT) return;
      const artist = artistName?.trim();
      const album = albumName?.trim() || null;
      const mbid = releaseMbid?.trim() || null;
      if (!artist || (!album && !mbid)) return;
      const key = album
        ? `${artist.toLowerCase()}::${album.toLowerCase()}`
        : `mbid:${mbid}`;
      const existing = candidates.get(key);
      if (!existing) {
        candidates.set(key, {
          artistName: artist,
          albumName: album,
          releaseMbid: mbid,
        });
      } else if (!existing.releaseMbid && mbid) {
        existing.releaseMbid = mbid;
      }
    };

    if (sources.nowPlaying && !sources.nowPlaying.artUrl) {
      addCandidate(
        sources.nowPlaying.artistName,
        sources.nowPlaying.albumName,
      );
    }
    for (const album of sources.topAlbums ?? []) {
      if (!album.artUrl) {
        addCandidate(album.artistName, album.name);
      }
    }
    for (const listen of sources.recentListens ?? []) {
      if (!listen.artUrl) {
        addCandidate(listen.artistName, listen.albumName, listen.releaseMbid);
      }
    }

    for (const input of candidates.values()) {
      artwork.enqueueLookup(input);
    }
  };

  const igdbBackfillAttemptedAt = new Map<string, number>();
  let inflightIgdbBackfill: Promise<void> | null = null;
  const anilistBackfillAttemptedAt = new Map<string, number>();
  let inflightAniListBackfill: Promise<void> | null = null;

  const ensureIgdbMetadataBackfilled = async (): Promise<void> => {
    if (!igdb?.configured) return;
    if (inflightIgdbBackfill) {
      await inflightIgdbBackfill;
      return;
    }

    const now = Date.now();
    const pending = db
      .listIgdbItemsMissingUrl()
      .filter(
        (item) =>
          now - (igdbBackfillAttemptedAt.get(item.id) ?? 0) >=
          IGDB_BACKFILL_RETRY_COOLDOWN_MS,
      );
    if (pending.length === 0) return;

    inflightIgdbBackfill = (async () => {
      for (const item of pending) {
        igdbBackfillAttemptedAt.set(item.id, now);
      }
      try {
        const fetched = await igdb.getGamesByIds(
          pending.map((item) => item.externalId),
        );
        const byExternalId = new Map(
          fetched.map((game) => [game.externalId, game]),
        );
        for (const item of pending) {
          const match = byExternalId.get(item.externalId);
          if (!match?.metadata) continue;
          const patch: Record<string, unknown> = {};
          if (typeof match.metadata.slug === "string" && match.metadata.slug) {
            patch.slug = match.metadata.slug;
          }
          if (typeof match.metadata.url === "string" && match.metadata.url) {
            patch.url = match.metadata.url;
          }
          if (Object.keys(patch).length > 0) {
            db.mergeMediaItemMetadata(item.id, patch);
          }
        }
      } catch {
        // Never fail a read API request if IGDB backfill fails
      }
    })();

    try {
      await inflightIgdbBackfill;
    } finally {
      inflightIgdbBackfill = null;
    }
  };

  const ensureAniListMetadataBackfilled = async (): Promise<void> => {
    if (!anilist?.configured) return;
    if (inflightAniListBackfill) {
      await inflightAniListBackfill;
      return;
    }

    const now = Date.now();
    const pending = db
      .listAniListItemsMissingRuntime()
      .filter(
        (item) =>
          now - (anilistBackfillAttemptedAt.get(item.id) ?? 0) >=
          ANILIST_BACKFILL_RETRY_COOLDOWN_MS,
      );
    if (pending.length === 0) return;

    inflightAniListBackfill = (async () => {
      for (const item of pending) {
        anilistBackfillAttemptedAt.set(item.id, now);
      }
      try {
        const fetched = await anilist.getAnimeByIds(
          pending.map((item) => item.externalId),
        );
        const byExternalId = new Map(
          fetched.map((anime) => [anime.externalId, anime]),
        );
        for (const item of pending) {
          const match = byExternalId.get(item.externalId);
          if (!match?.runtimeMinutes || match.runtimeMinutes <= 0) continue;
          db.backfillItemRuntimeAndLogs(item.id, match.runtimeMinutes);
        }
      } catch {
        // Never fail a read API request if AniList backfill fails
      }
    })();

    try {
      await inflightAniListBackfill;
    } finally {
      inflightAniListBackfill = null;
    }
  };

  const ensureReadMetadataBackfilled = async (): Promise<void> => {
    await Promise.all([
      ensureIgdbMetadataBackfilled(),
      ensureAniListMetadataBackfilled(),
    ]);
  };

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
      await ensureIgdbMetadataBackfilled();
      const raw = db.getNowPlaying(Date.now(), {
        excludeIgnored: shouldExcludeIgnored(request),
      });
      enqueueMissingMusicArtwork({ nowPlaying: raw.music });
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
      await ensureReadMetadataBackfilled();
      const raw = db.getOverview(range, defaultTimezone, Date.now(), {
        excludeIgnored: shouldExcludeIgnored(request),
      });
      enqueueMissingMusicArtwork({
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
      await ensureReadMetadataBackfilled();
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
      await ensureReadMetadataBackfilled();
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
      enqueueMissingMusicArtwork({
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
      await ensureReadMetadataBackfilled();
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
      await ensureReadMetadataBackfilled();
      const origin = resolveOrigin(request, publicOrigin);
      const profile = db.getProfileSettings(defaultTimezone);
      const logs = db.getRecentLogsForFeed(50, {
        excludeIgnored: shouldExcludeIgnored(request),
      });

      const feed = {
        version: "https://jsonfeed.org/version/1.1",
        title: `${profile.displayName} — Consumption Diary`,
        home_page_url: origin,
        feed_url: `${origin}/api/v1/feed.json`,
        description: profile.bio || "Personal media consumption log",
        authors: [{ name: profile.displayName }],
        items: logs.map((log) => {
          const badge = formatLogBadge(log);
          const ratingPart = log.rating != null ? ` · ★ ${log.rating}/10` : "";
          const summary = `${badge}${ratingPart}`;
          const contentText = log.note ? `${summary}\n\n${log.note}` : summary;
          return {
            id: log.id,
            url: `${origin}/item/${encodeURIComponent(log.itemId)}`,
            ...(log.item.externalUrl
              ? { external_url: log.item.externalUrl }
              : {}),
            title: `${log.item.title} (${badge})`,
            summary,
            content_text: contentText,
            ...(log.item.posterUrl
              ? {
                  image: resolvePosterUrlForExternal(
                    log.item.posterUrl,
                    origin,
                  ),
                }
              : {}),
            date_published: new Date(log.loggedAt).toISOString(),
            tags: [log.kind, ...log.tags],
          };
        }),
      };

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
      await ensureReadMetadataBackfilled();
      const origin = resolveOrigin(request, publicOrigin);
      const profile = db.getProfileSettings(defaultTimezone);
      const logs = db.getRecentLogsForFeed(50, {
        excludeIgnored: shouldExcludeIgnored(request),
      });
      const updatedIso =
        logs.length > 0
          ? new Date(logs[0].loggedAt).toISOString()
          : new Date(0).toISOString();

      const entriesXml = logs
        .map((log) => {
          const badge = formatLogBadge(log);
          const ratingPart = log.rating != null ? ` · ★ ${log.rating}/10` : "";
          const summary = `${badge}${ratingPart}`;
          const body = log.note ? `${summary}\n\n${log.note}` : summary;
          const itemUrl = `${origin}/item/${encodeURIComponent(log.itemId)}`;
          const publishedIso = new Date(log.loggedAt).toISOString();
          const categories = [log.kind, ...log.tags]
            .map((tag) => `    <category term="${escapeXml(tag)}"/>`)
            .join("\n");

          return [
            "  <entry>",
            `    <id>urn:scrobbl:log:${escapeXml(log.id)}</id>`,
            `    <title>${escapeXml(`${log.item.title} (${badge})`)}</title>`,
            `    <link href="${escapeXml(itemUrl)}" rel="alternate"/>`,
            ...(log.item.externalUrl
              ? [
                  `    <link href="${escapeXml(log.item.externalUrl)}" rel="related"/>`,
                ]
              : []),
            `    <updated>${publishedIso}</updated>`,
            `    <published>${publishedIso}</published>`,
            `    <summary type="text">${escapeXml(body)}</summary>`,
            categories,
            "  </entry>",
          ]
            .filter(Boolean)
            .join("\n");
        })
        .join("\n");

      const xml = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<feed xmlns="http://www.w3.org/2005/Atom">',
        `  <id>${escapeXml(`${origin}/api/v1/feed.xml`)}</id>`,
        `  <title>${escapeXml(`${profile.displayName} — Consumption Diary`)}</title>`,
        `  <link href="${escapeXml(`${origin}/api/v1/feed.xml`)}" rel="self" type="application/atom+xml"/>`,
        `  <link href="${escapeXml(origin)}" rel="alternate" type="text/html"/>`,
        `  <updated>${updatedIso}</updated>`,
        `  <author><name>${escapeXml(profile.displayName)}</name></author>`,
        entriesXml,
        "</feed>",
      ]
        .filter(Boolean)
        .join("\n");

      return sendWithEtag(
        request,
        reply,
        xml,
        "application/atom+xml; charset=utf-8",
      );
    },
  );
}
