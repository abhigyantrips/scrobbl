import type { FastifyInstance } from "fastify";
import {
  listenBrainzListensQuerySchema,
  listenBrainzSubmitSchema,
} from "../../shared/validation.js";
import { isAdminSessionValid, type AuthGuards } from "../auth.js";
import type { ScrobblDatabase } from "../database.js";
import { formatDateInTimezone } from "../dates.js";
import { HttpError } from "../log-metrics.js";
import type { ArtworkResolver } from "../providers/artwork.js";

export type ListenBrainzRoutesOptions = {
  db: ScrobblDatabase;
  guards: AuthGuards;
  artwork: ArtworkResolver;
  defaultTimezone: string;
};

function extractDurationMs(
  additionalInfo?: {
    duration_ms?: number;
    duration?: number;
  },
): number | null {
  if (!additionalInfo) return null;
  if (
    typeof additionalInfo.duration_ms === "number" &&
    additionalInfo.duration_ms > 0
  ) {
    return Math.round(additionalInfo.duration_ms);
  }
  if (
    typeof additionalInfo.duration === "number" &&
    additionalInfo.duration > 0
  ) {
    return Math.round(additionalInfo.duration * 1000);
  }
  return null;
}

function extractArtistMbid(
  additionalInfo?: {
    artist_mbids?: string[];
    artist_mbid?: string;
  },
): string | null {
  if (!additionalInfo) return null;
  const fromArray = additionalInfo.artist_mbids?.find((v) => v.trim());
  if (fromArray) return fromArray.trim();
  if (additionalInfo.artist_mbid?.trim()) {
    return additionalInfo.artist_mbid.trim();
  }
  return null;
}

export function registerListenBrainzRoutes(
  app: FastifyInstance,
  options: ListenBrainzRoutesOptions,
): void {
  const { db, guards, artwork, defaultTimezone } = options;

  const infoHandler = async () => ({
    status: "ok",
    service: "scrobbl",
    listenbrainz_api: "1",
  });

  app.get("/apis/listenbrainz", infoHandler);
  app.get("/apis/listenbrainz/", infoHandler);
  app.get("/apis/listenbrainz/1", infoHandler);
  app.get("/apis/listenbrainz/1/", infoHandler);

  for (const prefix of ["/apis/listenbrainz/1", "/1"] as const) {
    app.get(`${prefix}/validate-token`, async (request, reply) => {
      const auth = guards.authenticateToken(request, ["scrobble"]);
      if (!auth.ok) {
        return reply.code(auth.status).send({
          code: auth.status,
          message:
            auth.status === 403 ? "Insufficient token scope." : "Invalid token.",
          valid: false,
        });
      }
      const profile = db.getProfileSettings(defaultTimezone);
      return {
        code: 200,
        message: "Token valid.",
        valid: true,
        user_name: profile.username,
      };
    });

    app.post(
      `${prefix}/submit-listens`,
      {
        preHandler: guards.requireScrobble,
        config: {
          rateLimit: {
            max: 120,
            timeWindow: "1 minute",
          },
        },
      },
      async (request) => {
        const body = listenBrainzSubmitSchema.parse(request.body);
        const now = Date.now();
        const profile = db.getProfileSettings(defaultTimezone);

        if (body.listen_type === "playing_now") {
          if (body.payload.length !== 1) {
            throw new HttpError(
              400,
              "playing_now requires exactly 1 track in payload",
            );
          }
          const meta = body.payload[0].track_metadata;
          const durationMs = extractDurationMs(meta.additional_info);
          const albumName = meta.release_name?.trim() || null;
          const releaseMbid =
            meta.additional_info?.release_mbid?.trim() || null;
          const cachedArt =
            (releaseMbid
              ? db.getArtworkCache(`mbid:${releaseMbid}`)?.artUrl
              : null) ?? null;

          db.setMusicNowPlaying({
            trackName: meta.track_name,
            artistName: meta.artist_name,
            albumName,
            durationMs,
            artUrl: cachedArt,
            updatedAt: now,
            expiresAt: now + Math.max(durationMs ?? 0, 300_000),
          });

          artwork.enqueueLookup({
            artistName: meta.artist_name,
            albumName,
            releaseMbid,
          });

          return { status: "ok" };
        }

        if (body.listen_type === "single") {
          if (body.payload.length !== 1) {
            throw new HttpError(
              400,
              "single listen_type requires exactly 1 item in payload",
            );
          }
          const entry = body.payload[0];
          if (entry.listened_at === undefined) {
            throw new HttpError(
              400,
              "listened_at (Unix seconds) is required for single listens",
            );
          }

          const meta = entry.track_metadata;
          const listenedAt = entry.listened_at * 1000;
          const listenedDate = formatDateInTimezone(
            listenedAt,
            profile.timezone,
          );
          const albumName = meta.release_name?.trim() || null;
          const releaseMbid =
            meta.additional_info?.release_mbid?.trim() || null;

          const result = db.insertMusicListenIfUnique(
            {
              listenedAt,
              listenedDate,
              trackName: meta.track_name,
              artistName: meta.artist_name,
              albumName,
              durationMs: extractDurationMs(meta.additional_info),
              recordingMbid:
                meta.additional_info?.recording_mbid?.trim() || null,
              releaseMbid,
              artistMbid: extractArtistMbid(meta.additional_info),
              source: "listenbrainz",
            },
            120_000,
            now,
          );

          db.clearMusicNowPlayingIfMatching(result.normKey);

          if (result.inserted) {
            artwork.enqueueLookup({
              artistName: meta.artist_name,
              albumName,
              releaseMbid,
            });
          }

          return { status: "ok" };
        }

        // listen_type === "import"
        const rows = body.payload.map((entry) => {
          if (entry.listened_at === undefined) {
            throw new HttpError(
              400,
              "Every item in an import payload requires listened_at",
            );
          }
          const meta = entry.track_metadata;
          const listenedAt = entry.listened_at * 1000;
          return {
            listenedAt,
            listenedDate: formatDateInTimezone(listenedAt, profile.timezone),
            trackName: meta.track_name,
            artistName: meta.artist_name,
            albumName: meta.release_name?.trim() || null,
            durationMs: extractDurationMs(meta.additional_info),
            recordingMbid:
              meta.additional_info?.recording_mbid?.trim() || null,
            releaseMbid: meta.additional_info?.release_mbid?.trim() || null,
            artistMbid: extractArtistMbid(meta.additional_info),
            source: "lbz_import" as const,
          };
        });

        const batch = db.insertMusicListensBatch(rows, 120_000, now);

        if (batch.inserted > 0) {
          const seen = new Set<string>();
          for (const row of rows) {
            if (seen.size >= 10) break;
            if (!row.albumName && !row.releaseMbid) continue;
            const key =
              row.releaseMbid ||
              `${row.artistName.toLowerCase()}::${row.albumName?.toLowerCase()}`;
            if (seen.has(key)) continue;
            seen.add(key);
            artwork.enqueueLookup({
              artistName: row.artistName,
              albumName: row.albumName,
              releaseMbid: row.releaseMbid,
            });
          }
        }

        return { status: "ok" };
      },
    );

    app.get<{ Params: { username: string } }>(
      `${prefix}/user/:username/listens`,
      async (request, reply) => {
        if (!isAdminSessionValid(request)) {
          const auth = guards.authenticateToken(request, ["read", "scrobble"]);
          if (!auth.ok) {
            return reply.code(auth.status).send({ error: auth.error });
          }
        }

        const query = listenBrainzListensQuerySchema.parse(request.query);
        const listens = db.getListenBrainzListens({
          count: query.count,
          maxTsSec: query.max_ts,
          minTsSec: query.min_ts,
        });

        const username = request.params.username;
        const latestTs =
          listens.length > 0 ? Math.floor(listens[0].listenedAt / 1000) : 0;
        const oldestTs =
          listens.length > 0
            ? Math.floor(listens[listens.length - 1].listenedAt / 1000)
            : 0;

        return {
          payload: {
            count: listens.length,
            latest_listen_ts: latestTs,
            oldest_listen_ts: oldestTs,
            user_id: username,
            listens: listens.map((listen) => {
              const additionalInfo: Record<string, unknown> = {};
              if (listen.durationMs != null) {
                additionalInfo.duration_ms = listen.durationMs;
              }
              if (listen.recordingMbid) {
                additionalInfo.recording_mbid = listen.recordingMbid;
              }
              if (listen.releaseMbid) {
                additionalInfo.release_mbid = listen.releaseMbid;
              }
              if (listen.artistMbid) {
                additionalInfo.artist_mbids = [listen.artistMbid];
              }
              return {
                listened_at: Math.floor(listen.listenedAt / 1000),
                user_name: username,
                track_metadata: {
                  track_name: listen.trackName,
                  artist_name: listen.artistName,
                  ...(listen.albumName
                    ? { release_name: listen.albumName }
                    : {}),
                  ...(Object.keys(additionalInfo).length > 0
                    ? { additional_info: additionalInfo }
                    : {}),
                },
              };
            }),
          },
        };
      },
    );
  }
}
