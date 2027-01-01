import { desc, eq } from "drizzle-orm";
import type {
  DailyActivityPoint,
  ExportSnapshotResponse,
  GameNowPlayingInfo,
  MediaItem,
  MediaKind,
  MusicListenItem,
  NowPlayingResponse,
  OverviewKpis,
  OverviewResponse,
  RankedMusicStat,
  TimeRange,
  TopGameStat,
} from "../../../shared/types.js";
import { resolveGameNowPlayingExternalUrl } from "../../../shared/external-url.js";
import {
  formatDateInTimezone,
  getRangeStartDate,
  listDateStringsBetween,
} from "../../dates.js";
import {
  JOINED_LOG_SELECT,
  mapConsumptionLogRow,
  mapJoinedLogRow,
  mapMediaItemRow,
  mapRawMediaItemRow,
  type RawJoinedLogRow,
  type RawMediaItemRow,
} from "../mappers.js";
import * as schema from "../schema.js";
import type { DbContext } from "../types.js";
import type { MediaRepository } from "./media.js";
import type { MusicRepository } from "./music.js";
import type { SettingsRepository } from "./settings.js";

export class AnalyticsRepository {
  constructor(
    private readonly ctx: DbContext,
    private readonly settings: SettingsRepository,
    private readonly media: MediaRepository,
    private readonly music: MusicRepository,
  ) {}

  getNowPlaying(
    now = Date.now(),
    options?: { excludeIgnored?: boolean },
  ): NowPlayingResponse {
    const music = this.music.getMusicNowPlaying(now);

    const gameRow = this.ctx.db
      .select()
      .from(schema.gameNowPlaying)
      .where(eq(schema.gameNowPlaying.id, 1))
      .get();

    let linkedGameItem: MediaItem | null = null;
    if (gameRow && gameRow.active) {
      if (gameRow.itemId) {
        linkedGameItem = this.media.getMediaItemById(gameRow.itemId);
      } else if (gameRow.externalGameId) {
        if (gameRow.platform === "steam") {
          linkedGameItem = this.media.findMediaItemBySteamAppId(
            gameRow.externalGameId,
          );
        } else if (gameRow.platform === "epic") {
          linkedGameItem = this.media.findMediaItemByEpicArtifactId(
            gameRow.externalGameId,
          );
        }
      }
    }

    const suppressGame = Boolean(
      options?.excludeIgnored && linkedGameItem?.ignored,
    );

    const game: GameNowPlayingInfo | null =
      gameRow && gameRow.active && !suppressGame
        ? {
            platform: gameRow.platform,
            externalGameId: gameRow.externalGameId,
            itemId: linkedGameItem?.id ?? gameRow.itemId,
            gameName: linkedGameItem ? linkedGameItem.title : gameRow.gameName,
            posterUrl: linkedGameItem
              ? linkedGameItem.posterUrl
              : gameRow.posterUrl,
            externalUrl: resolveGameNowPlayingExternalUrl({
              platform: gameRow.platform,
              externalGameId: gameRow.externalGameId,
              linkedItem: linkedGameItem,
            }),
            startedAt: gameRow.startedAt,
            updatedAt: gameRow.updatedAt,
          }
        : null;

    return { music, game };
  }

  getOverview(
    range: TimeRange,
    defaultTimezone = "Asia/Kolkata",
    now = Date.now(),
    options?: { excludeIgnored?: boolean },
  ): OverviewResponse {
    const profile = this.settings.getProfileSettings(defaultTimezone);
    const startDate = getRangeStartDate(range, profile.timezone, now);
    const todayDate = formatDateInTimezone(now, profile.timezone);
    const nowPlaying = this.getNowPlaying(now, options);

    const logConditions: string[] = [];
    const logDateParams: unknown[] = [];
    if (startDate) {
      logConditions.push("l.logged_date >= ?");
      logDateParams.push(startDate);
    }
    if (options?.excludeIgnored) {
      logConditions.push("COALESCE(i.ignored, 0) = 0");
    }
    const logDateFilter =
      logConditions.length > 0 ? `WHERE ${logConditions.join(" AND ")}` : "";

    const kpiRows = this.ctx.sqlite
      .prepare(
        `
        SELECT
          l.kind AS kind,
          COUNT(*) AS log_count,
          COALESCE(SUM(
            CASE
              WHEN l.duration_minutes IS NOT NULL THEN l.duration_minutes
              WHEN l.kind IN ('tv', 'anime') AND l.ep_start IS NOT NULL AND COALESCE(json_extract(i.overrides_json, '$.runtimeMinutes'), i.runtime_minutes) IS NOT NULL THEN
                (COALESCE(l.ep_end, l.ep_start) - l.ep_start + 1) * COALESCE(json_extract(i.overrides_json, '$.runtimeMinutes'), i.runtime_minutes)
              ELSE 0
            END
          ), 0) AS total_minutes,
          COALESCE(SUM(
            CASE
              WHEN l.ep_start IS NOT NULL AND l.ep_end IS NOT NULL THEN (l.ep_end - l.ep_start + 1)
              WHEN l.ep_start IS NOT NULL THEN 1
              ELSE 0
            END
          ), 0) AS total_episodes,
          COALESCE(SUM(l.pages_read), 0) AS total_pages
        FROM consumption_logs l
        LEFT JOIN media_items i ON i.id = l.item_id
        ${logDateFilter}
        GROUP BY l.kind
        `,
      )
      .all(...logDateParams) as {
      kind: MediaKind;
      log_count: number;
      total_minutes: number;
      total_episodes: number;
      total_pages: number;
    }[];

    const musicDateFilter = startDate ? "WHERE listened_date >= ?" : "";
    const musicDateParams = startDate ? [startDate] : [];
    const musicKpi = this.ctx.sqlite
      .prepare(
        `
        SELECT
          COUNT(*) AS scrobbles,
          COALESCE(SUM(COALESCE(duration_ms, 210000)), 0) AS total_ms
        FROM music_listens
        ${musicDateFilter}
        `,
      )
      .get(...musicDateParams) as { scrobbles: number; total_ms: number };

    const kpis: OverviewKpis = {
      movies: { count: 0, totalMinutes: 0 },
      tv: { episodes: 0, logCount: 0, totalMinutes: 0 },
      anime: { episodes: 0, logCount: 0, totalMinutes: 0 },
      games: { totalMinutes: 0, sessions: 0 },
      books: { pagesRead: 0, logCount: 0 },
      music: {
        scrobbles: musicKpi.scrobbles,
        estimatedMinutes:
          musicKpi.scrobbles > 0 ? Math.round(musicKpi.total_ms / 60_000) : 0,
      },
    };

    for (const row of kpiRows) {
      switch (row.kind) {
        case "movie":
          kpis.movies = {
            count: row.log_count,
            totalMinutes: row.total_minutes,
          };
          break;
        case "tv":
          kpis.tv = {
            episodes: row.total_episodes,
            logCount: row.log_count,
            totalMinutes: row.total_minutes,
          };
          break;
        case "anime":
          kpis.anime = {
            episodes: row.total_episodes,
            logCount: row.log_count,
            totalMinutes: row.total_minutes,
          };
          break;
        case "game":
          kpis.games = {
            totalMinutes: row.total_minutes,
            sessions: row.log_count,
          };
          break;
        case "book":
          kpis.books = {
            pagesRead: row.total_pages,
            logCount: row.log_count,
          };
          break;
      }
    }

    const dailyMap = new Map<string, DailyActivityPoint>();
    const ensureDay = (date: string): DailyActivityPoint => {
      let point = dailyMap.get(date);
      if (!point) {
        point = {
          date,
          movie: 0,
          tv: 0,
          anime: 0,
          game: 0,
          book: 0,
          music: 0,
          total: 0,
        };
        dailyMap.set(date, point);
      }
      return point;
    };

    if (startDate) {
      for (const date of listDateStringsBetween(startDate, todayDate)) {
        ensureDay(date);
      }
    }

    const dailyLogRows = this.ctx.sqlite
      .prepare(
        `
        SELECT
          l.logged_date AS date,
          l.kind AS kind,
          ROUND(
            SUM(
              CASE l.kind
                WHEN 'game' THEN COALESCE(l.duration_minutes, 0)
                WHEN 'movie' THEN COALESCE(
                  l.duration_minutes,
                  (COALESCE(l.progress_percent, 100.0) / 100.0) * COALESCE(json_extract(i.overrides_json, '$.runtimeMinutes'), i.runtime_minutes, 110)
                )
                WHEN 'tv' THEN COALESCE(
                  l.duration_minutes,
                  (
                    CASE
                      WHEN l.ep_start IS NOT NULL AND l.ep_end IS NOT NULL THEN (l.ep_end - l.ep_start + 1)
                      WHEN l.ep_start IS NOT NULL THEN 1
                      ELSE 1
                    END
                  ) * COALESCE(json_extract(i.overrides_json, '$.runtimeMinutes'), i.runtime_minutes, 45)
                )
                WHEN 'anime' THEN COALESCE(
                  l.duration_minutes,
                  (
                    CASE
                      WHEN l.ep_start IS NOT NULL AND l.ep_end IS NOT NULL THEN (l.ep_end - l.ep_start + 1)
                      WHEN l.ep_start IS NOT NULL THEN 1
                      ELSE 1
                    END
                  ) * COALESCE(json_extract(i.overrides_json, '$.runtimeMinutes'), i.runtime_minutes, 24)
                )
                WHEN 'book' THEN COALESCE(
                  l.duration_minutes,
                  (
                    COALESCE(
                      l.pages_read,
                      CASE
                        WHEN l.page_start IS NOT NULL AND l.page_end IS NOT NULL THEN (l.page_end - l.page_start + 1)
                        WHEN l.progress_percent IS NOT NULL AND COALESCE(json_extract(i.overrides_json, '$.pageCount'), i.page_count) IS NOT NULL THEN (l.progress_percent / 100.0) * COALESCE(json_extract(i.overrides_json, '$.pageCount'), i.page_count)
                        ELSE 20.0
                      END
                    ) * 1.5
                  )
                )
                ELSE 0
              END
            )
          ) AS minutes
        FROM consumption_logs l
        LEFT JOIN media_items i ON i.id = l.item_id
        ${logDateFilter}
        GROUP BY l.logged_date, l.kind
        ORDER BY l.logged_date ASC
        `,
      )
      .all(...logDateParams) as {
      date: string;
      kind: MediaKind;
      minutes: number;
    }[];

    for (const row of dailyLogRows) {
      const minutes = Math.max(0, Math.round(row.minutes));
      const point = ensureDay(row.date);
      point[row.kind] += minutes;
      point.total += minutes;
    }

    const dailyMusicRows = this.ctx.sqlite
      .prepare(
        `
        SELECT
          listened_date AS date,
          COALESCE(SUM(COALESCE(duration_ms, 210000)), 0) AS total_ms
        FROM music_listens
        ${musicDateFilter}
        GROUP BY listened_date
        ORDER BY listened_date ASC
        `,
      )
      .all(...musicDateParams) as { date: string; total_ms: number }[];

    for (const row of dailyMusicRows) {
      const minutes = Math.max(0, Math.round(row.total_ms / 60_000));
      const point = ensureDay(row.date);
      point.music += minutes;
      point.total += minutes;
    }

    const dailyActivity = Array.from(dailyMap.values()).sort((a, b) =>
      a.date.localeCompare(b.date),
    );

    const recentLogRows = this.ctx.sqlite
      .prepare(
        `
        ${JOINED_LOG_SELECT}
        ${logDateFilter}
        ORDER BY l.logged_date DESC, l.logged_at DESC, l.created_at DESC, l.id DESC
        LIMIT 12
        `,
      )
      .all(...logDateParams) as RawJoinedLogRow[];
    const recentLogs = recentLogRows.map(mapJoinedLogRow);

    const topGamesConditions = ["l.kind = 'game'", ...logConditions];
    const topGamesWhere = `WHERE ${topGamesConditions.join(" AND ")}`;
    const topGameRows = this.ctx.sqlite
      .prepare(
        `
        SELECT
          i.*,
          COALESCE(SUM(l.duration_minutes), 0) AS total_minutes,
          COUNT(*) AS sessions,
          MAX(l.logged_at) AS last_played_at
        FROM consumption_logs l
        INNER JOIN media_items i ON i.id = l.item_id
        ${topGamesWhere}
        GROUP BY i.id
        ORDER BY total_minutes DESC, last_played_at DESC
        LIMIT 8
        `,
      )
      .all(...logDateParams) as (RawMediaItemRow & {
      total_minutes: number;
      sessions: number;
      last_played_at: number;
    })[];

    const topGames: TopGameStat[] = topGameRows.map((row) => ({
      item: mapRawMediaItemRow(row),
      totalMinutes: row.total_minutes,
      sessions: row.sessions,
      lastPlayedAt: row.last_played_at,
    }));

    const recentListenRows = this.ctx.sqlite
      .prepare(
        `
        SELECT *
        FROM music_listens
        ${musicDateFilter}
        ORDER BY listened_at DESC
        LIMIT 5
        `,
      )
      .all(...musicDateParams) as {
      id: string;
      listened_at: number;
      listened_date: string;
      track_name: string;
      artist_name: string;
      album_name: string | null;
      duration_ms: number | null;
      recording_mbid: string | null;
      release_mbid: string | null;
      artist_mbid: string | null;
      source: MusicListenItem["source"];
    }[];

    const recentListens: MusicListenItem[] = recentListenRows.map((r) => ({
      id: r.id,
      listenedAt: r.listened_at,
      listenedDate: r.listened_date,
      trackName: r.track_name,
      artistName: r.artist_name,
      albumName: r.album_name,
      durationMs: r.duration_ms,
      recordingMbid: r.recording_mbid,
      releaseMbid: r.release_mbid,
      artistMbid: r.artist_mbid,
      artUrl: this.music.lookupArtworkUrl(
        r.artist_name,
        r.album_name,
        r.release_mbid,
      ),
      source: r.source,
    }));

    const topArtists = (
      this.ctx.sqlite
        .prepare(
          `
          SELECT artist_name AS name, COUNT(*) AS plays
          FROM music_listens
          ${musicDateFilter}
          GROUP BY artist_name
          ORDER BY plays DESC, artist_name ASC
          LIMIT 5
          `,
        )
        .all(...musicDateParams) as { name: string; plays: number }[]
    ).map<RankedMusicStat>((r) => ({ name: r.name, plays: r.plays }));

    const topTracks = (
      this.ctx.sqlite
        .prepare(
          `
          SELECT track_name AS name, artist_name, COUNT(*) AS plays
          FROM music_listens
          ${musicDateFilter}
          GROUP BY norm_key
          ORDER BY plays DESC, track_name ASC
          LIMIT 5
          `,
        )
        .all(...musicDateParams) as {
        name: string;
        artist_name: string;
        plays: number;
      }[]
    ).map<RankedMusicStat>((r) => ({
      name: r.name,
      artistName: r.artist_name,
      plays: r.plays,
    }));

    const albumWhere = startDate
      ? "WHERE album_name IS NOT NULL AND album_name != '' AND listened_date >= ?"
      : "WHERE album_name IS NOT NULL AND album_name != ''";
    const topAlbums = (
      this.ctx.sqlite
        .prepare(
          `
          SELECT album_name AS name, artist_name, MAX(release_mbid) AS release_mbid, COUNT(*) AS plays
          FROM music_listens
          ${albumWhere}
          GROUP BY artist_name, album_name
          ORDER BY plays DESC, album_name ASC
          LIMIT 5
          `,
        )
        .all(...musicDateParams) as {
        name: string;
        artist_name: string;
        release_mbid: string | null;
        plays: number;
      }[]
    ).map<RankedMusicStat>((r) => ({
      name: r.name,
      artistName: r.artist_name,
      artUrl: this.music.lookupArtworkUrl(r.artist_name, r.name, r.release_mbid),
      plays: r.plays,
    }));

    return {
      range,
      profile,
      nowPlaying: nowPlaying.music,
      gameNowPlaying: nowPlaying.game,
      kpis,
      dailyActivity,
      recentLogs,
      topGames,
      musicSnapshot: {
        recentListens,
        topArtists,
        topTracks,
        topAlbums,
      },
    };
  }

  getExportSnapshot(
    defaultTimezone = "Asia/Kolkata",
  ): ExportSnapshotResponse {
    const profile = this.settings.getProfileSettings(defaultTimezone);
    const mediaItemRows = this.ctx.db
      .select()
      .from(schema.mediaItems)
      .orderBy(desc(schema.mediaItems.updatedAt))
      .all();

    const logRows = this.ctx.db
      .select()
      .from(schema.consumptionLogs)
      .orderBy(
        desc(schema.consumptionLogs.loggedAt),
        desc(schema.consumptionLogs.createdAt),
        desc(schema.consumptionLogs.id),
      )
      .all();

    const musicRows = this.ctx.db
      .select()
      .from(schema.musicListens)
      .orderBy(desc(schema.musicListens.listenedAt))
      .all();

    return {
      version: 1,
      exportedAt: new Date().toISOString(),
      profile,
      mediaItems: mediaItemRows.map(mapMediaItemRow),
      consumptionLogs: logRows.map(mapConsumptionLogRow),
      musicListens: musicRows.map((r) => ({
        id: r.id,
        listenedAt: r.listenedAt,
        listenedDate: r.listenedDate,
        trackName: r.trackName,
        artistName: r.artistName,
        albumName: r.albumName,
        durationMs: r.durationMs,
        recordingMbid: r.recordingMbid,
        releaseMbid: r.releaseMbid,
        artistMbid: r.artistMbid,
        artUrl: null,
        source: r.source,
      })),
    };
  }
}
