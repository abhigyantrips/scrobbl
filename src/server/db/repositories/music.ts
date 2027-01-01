import { and, eq, gte, lte } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type {
  ArtworkStatus,
  DailyMusicPoint,
  MusicAnalyticsResponse,
  MusicListenItem,
  MusicNowPlayingInfo,
  MusicSource,
  RankedMusicStat,
  TimeRange,
} from "../../../shared/types.js";
import {
  formatDateInTimezone,
  getRangeStartDate,
  listDateStringsBetween,
} from "../../dates.js";
import {
  decodeMusicCursor,
  encodeMusicCursor,
  normalizeArtworkAlbumKey,
  normalizeMusicTrackKey,
} from "../mappers.js";
import * as schema from "../schema.js";
import type { DbContext } from "../types.js";
import type { SettingsRepository } from "./settings.js";

type RawMusicListenRow = {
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
  source: MusicSource;
};

export class MusicRepository {
  constructor(
    private readonly ctx: DbContext,
    private readonly settings: SettingsRepository,
  ) {}

  getMusicNowPlaying(now = Date.now()): MusicNowPlayingInfo | null {
    const musicRow = this.ctx.db
      .select()
      .from(schema.musicNowPlaying)
      .where(eq(schema.musicNowPlaying.id, 1))
      .get();

    return musicRow && musicRow.expiresAt > now
      ? {
          trackName: musicRow.trackName,
          artistName: musicRow.artistName,
          albumName: musicRow.albumName,
          durationMs: musicRow.durationMs,
          artUrl: musicRow.artUrl,
          updatedAt: musicRow.updatedAt,
          expiresAt: musicRow.expiresAt,
        }
      : null;
  }

  lookupArtworkUrl(
    artistName: string,
    albumName: string | null,
    releaseMbid: string | null,
  ): string | null {
    if (releaseMbid) {
      const byMbid = this.ctx.db
        .select({ artUrl: schema.artworkCache.artUrl })
        .from(schema.artworkCache)
        .where(
          and(
            eq(schema.artworkCache.cacheKey, `mbid:${releaseMbid}`),
            eq(schema.artworkCache.status, "found"),
          ),
        )
        .get();
      if (byMbid?.artUrl) return byMbid.artUrl;
    }
    if (albumName) {
      const key = normalizeArtworkAlbumKey(artistName, albumName);
      const byAlbum = this.ctx.db
        .select({ artUrl: schema.artworkCache.artUrl })
        .from(schema.artworkCache)
        .where(
          and(
            eq(schema.artworkCache.cacheKey, key),
            eq(schema.artworkCache.status, "found"),
          ),
        )
        .get();
      if (byAlbum?.artUrl) return byAlbum.artUrl;
    }
    return null;
  }

  hasDuplicateListen(
    normKey: string,
    listenedAt: number,
    windowMs = 120_000,
  ): boolean {
    const row = this.ctx.db
      .select({ id: schema.musicListens.id })
      .from(schema.musicListens)
      .where(
        and(
          eq(schema.musicListens.normKey, normKey),
          gte(schema.musicListens.listenedAt, listenedAt - windowMs),
          lte(schema.musicListens.listenedAt, listenedAt + windowMs),
        ),
      )
      .get();
    return Boolean(row);
  }

  insertMusicListenIfUnique(
    input: {
      listenedAt: number;
      listenedDate: string;
      trackName: string;
      artistName: string;
      albumName: string | null;
      durationMs: number | null;
      recordingMbid: string | null;
      releaseMbid: string | null;
      artistMbid: string | null;
      source: MusicSource;
    },
    windowMs = 120_000,
    now = Date.now(),
  ): { inserted: boolean; id?: string; normKey: string } {
    const normKey = normalizeMusicTrackKey(input.artistName, input.trackName);
    if (this.hasDuplicateListen(normKey, input.listenedAt, windowMs)) {
      return { inserted: false, normKey };
    }
    const id = randomUUID();
    this.ctx.db
      .insert(schema.musicListens)
      .values({
        id,
        listenedAt: input.listenedAt,
        listenedDate: input.listenedDate,
        trackName: input.trackName,
        artistName: input.artistName,
        albumName: input.albumName,
        durationMs: input.durationMs,
        recordingMbid: input.recordingMbid,
        releaseMbid: input.releaseMbid,
        artistMbid: input.artistMbid,
        source: input.source,
        normKey,
        createdAt: now,
      })
      .run();
    return { inserted: true, id, normKey };
  }

  insertMusicListensBatch(
    items: Array<{
      listenedAt: number;
      listenedDate: string;
      trackName: string;
      artistName: string;
      albumName: string | null;
      durationMs: number | null;
      recordingMbid: string | null;
      releaseMbid: string | null;
      artistMbid: string | null;
      source: MusicSource;
    }>,
    windowMs = 120_000,
    now = Date.now(),
  ): { inserted: number; skippedDuplicates: number } {
    const dupStmt = this.ctx.sqlite.prepare(
      `
      SELECT 1 FROM music_listens
      WHERE norm_key = ? AND listened_at BETWEEN ? AND ?
      LIMIT 1
      `,
    );
    const insertStmt = this.ctx.sqlite.prepare(
      `
      INSERT INTO music_listens (
        id, listened_at, listened_date, track_name, artist_name, album_name,
        duration_ms, recording_mbid, release_mbid, artist_mbid, source, norm_key, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
    );

    return this.ctx.sqlite.transaction(() => {
      let inserted = 0;
      let skippedDuplicates = 0;
      for (const item of items) {
        const normKey = normalizeMusicTrackKey(item.artistName, item.trackName);
        const dup = dupStmt.get(
          normKey,
          item.listenedAt - windowMs,
          item.listenedAt + windowMs,
        );
        if (dup) {
          skippedDuplicates += 1;
          continue;
        }
        insertStmt.run(
          randomUUID(),
          item.listenedAt,
          item.listenedDate,
          item.trackName,
          item.artistName,
          item.albumName,
          item.durationMs,
          item.recordingMbid,
          item.releaseMbid,
          item.artistMbid,
          item.source,
          normKey,
          now,
        );
        inserted += 1;
      }
      return { inserted, skippedDuplicates };
    })();
  }

  setMusicNowPlaying(input: {
    trackName: string;
    artistName: string;
    albumName: string | null;
    durationMs: number | null;
    artUrl: string | null;
    updatedAt: number;
    expiresAt: number;
  }): void {
    this.ctx.db
      .insert(schema.musicNowPlaying)
      .values({ id: 1, ...input })
      .onConflictDoUpdate({
        target: schema.musicNowPlaying.id,
        set: input,
      })
      .run();
  }

  clearMusicNowPlayingIfMatching(normKey: string): void {
    const current = this.ctx.db
      .select()
      .from(schema.musicNowPlaying)
      .where(eq(schema.musicNowPlaying.id, 1))
      .get();
    if (!current) return;
    if (
      normalizeMusicTrackKey(current.artistName, current.trackName) === normKey
    ) {
      this.ctx.db
        .delete(schema.musicNowPlaying)
        .where(eq(schema.musicNowPlaying.id, 1))
        .run();
    }
  }

  updateMusicNowPlayingArtIfMatching(
    artistName: string,
    albumName: string | null,
    artUrl: string,
  ): void {
    const current = this.ctx.db
      .select()
      .from(schema.musicNowPlaying)
      .where(eq(schema.musicNowPlaying.id, 1))
      .get();
    if (!current) return;
    const sameArtist =
      current.artistName.trim().toLowerCase() ===
      artistName.trim().toLowerCase();
    const sameAlbum =
      !albumName ||
      (current.albumName?.trim().toLowerCase() ?? "") ===
        albumName.trim().toLowerCase();
    if (sameArtist && sameAlbum && !current.artUrl) {
      this.ctx.db
        .update(schema.musicNowPlaying)
        .set({ artUrl })
        .where(eq(schema.musicNowPlaying.id, 1))
        .run();
    }
  }

  getArtworkCache(cacheKey: string): schema.ArtworkCacheRow | undefined {
    return this.ctx.db
      .select()
      .from(schema.artworkCache)
      .where(eq(schema.artworkCache.cacheKey, cacheKey))
      .get();
  }

  setArtworkCache(entry: {
    cacheKey: string;
    artUrl: string | null;
    localFile?: string | null;
    status: ArtworkStatus;
    fetchedAt: number;
  }): void {
    this.ctx.db
      .insert(schema.artworkCache)
      .values({
        cacheKey: entry.cacheKey,
        artUrl: entry.artUrl,
        localFile: entry.localFile ?? null,
        status: entry.status,
        fetchedAt: entry.fetchedAt,
      })
      .onConflictDoUpdate({
        target: schema.artworkCache.cacheKey,
        set: {
          artUrl: entry.artUrl,
          localFile: entry.localFile ?? null,
          status: entry.status,
          fetchedAt: entry.fetchedAt,
        },
      })
      .run();
  }

  clearArtworkMissCache(): number {
    const result = this.ctx.db
      .delete(schema.artworkCache)
      .where(eq(schema.artworkCache.status, "miss"))
      .run();
    return result.changes;
  }

  getListenBrainzListens(options: {
    count: number;
    maxTsSec?: number;
    minTsSec?: number;
  }): MusicListenItem[] {
    const conditions: string[] = [];
    const params: unknown[] = [];
    if (options.maxTsSec !== undefined) {
      conditions.push("listened_at < ?");
      params.push(options.maxTsSec * 1000);
    }
    if (options.minTsSec !== undefined) {
      conditions.push("listened_at > ?");
      params.push(options.minTsSec * 1000);
    }
    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const rows = this.ctx.sqlite
      .prepare(
        `
        SELECT *
        FROM music_listens
        ${where}
        ORDER BY listened_at DESC, id DESC
        LIMIT ?
        `,
      )
      .all(...params, options.count) as RawMusicListenRow[];

    return rows.map((r) => this.mapListenRow(r));
  }

  getMusicAnalytics(
    range: TimeRange,
    defaultTimezone = "UTC",
    options: {
      cursor?: string;
      limit: number;
      q?: string;
      artist?: string;
      album?: string;
      track?: string;
    } = { limit: 50 },
    now = Date.now(),
  ): MusicAnalyticsResponse {
    const profile = this.settings.getProfileSettings(defaultTimezone);
    const startDate = getRangeStartDate(range, profile.timezone, now);
    const todayDate = formatDateInTimezone(now, profile.timezone);
    const nowPlaying = this.getMusicNowPlaying(now);

    const dateWhere = startDate ? "WHERE listened_date >= ?" : "";
    const dateParams = startDate ? [startDate] : [];

    const summary = this.ctx.sqlite
      .prepare(
        `
        SELECT
          COUNT(*) AS total,
          COALESCE(SUM(COALESCE(duration_ms, 210000)), 0) AS total_ms
        FROM music_listens
        ${dateWhere}
        `,
      )
      .get(...dateParams) as { total: number; total_ms: number };

    const dailyMap = new Map<string, number>();
    if (startDate) {
      for (const d of listDateStringsBetween(startDate, todayDate)) {
        dailyMap.set(d, 0);
      }
    }
    const dailyRows = this.ctx.sqlite
      .prepare(
        `
        SELECT listened_date AS date, COUNT(*) AS plays
        FROM music_listens
        ${dateWhere}
        GROUP BY listened_date
        ORDER BY listened_date ASC
        `,
      )
      .all(...dateParams) as { date: string; plays: number }[];
    for (const row of dailyRows) {
      dailyMap.set(row.date, (dailyMap.get(row.date) ?? 0) + row.plays);
    }
    const dailyListens: DailyMusicPoint[] = Array.from(dailyMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, plays]) => ({ date, plays }));

    const topArtists = (
      this.ctx.sqlite
        .prepare(
          `
          SELECT artist_name AS name, COUNT(*) AS plays
          FROM music_listens
          ${dateWhere}
          GROUP BY artist_name
          ORDER BY plays DESC, artist_name ASC
          LIMIT 15
          `,
        )
        .all(...dateParams) as { name: string; plays: number }[]
    ).map<RankedMusicStat>((r) => ({ name: r.name, plays: r.plays }));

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
          LIMIT 15
          `,
        )
        .all(...dateParams) as {
        name: string;
        artist_name: string;
        release_mbid: string | null;
        plays: number;
      }[]
    ).map<RankedMusicStat>((r) => ({
      name: r.name,
      artistName: r.artist_name,
      artUrl: this.lookupArtworkUrl(r.artist_name, r.name, r.release_mbid),
      plays: r.plays,
    }));

    const topTracks = (
      this.ctx.sqlite
        .prepare(
          `
          SELECT track_name AS name, artist_name, MAX(album_name) AS album_name, MAX(release_mbid) AS release_mbid, COUNT(*) AS plays
          FROM music_listens
          ${dateWhere}
          GROUP BY norm_key
          ORDER BY plays DESC, track_name ASC
          LIMIT 15
          `,
        )
        .all(...dateParams) as {
        name: string;
        artist_name: string;
        album_name: string | null;
        release_mbid: string | null;
        plays: number;
      }[]
    ).map<RankedMusicStat>((r) => ({
      name: r.name,
      artistName: r.artist_name,
      artUrl: this.lookupArtworkUrl(r.artist_name, r.album_name, r.release_mbid),
      plays: r.plays,
    }));

    const pageConditions: string[] = [];
    const pageParams: unknown[] = [];
    if (startDate) {
      pageConditions.push("listened_date >= ?");
      pageParams.push(startDate);
    }
    if (options.artist?.trim()) {
      pageConditions.push("LOWER(artist_name) = LOWER(?)");
      pageParams.push(options.artist.trim());
    }
    if (options.album?.trim()) {
      pageConditions.push("LOWER(COALESCE(album_name, '')) = LOWER(?)");
      pageParams.push(options.album.trim());
    }
    if (options.track?.trim()) {
      pageConditions.push("LOWER(track_name) = LOWER(?)");
      pageParams.push(options.track.trim());
    }
    if (options.q?.trim()) {
      const pattern = `%${options.q.trim().toLowerCase()}%`;
      pageConditions.push(
        "(LOWER(track_name) LIKE ? OR LOWER(artist_name) LIKE ? OR LOWER(COALESCE(album_name, '')) LIKE ?)",
      );
      pageParams.push(pattern, pattern, pattern);
    }
    if (options.cursor) {
      const decoded = decodeMusicCursor(options.cursor);
      if (decoded) {
        const [cursorAt, cursorId] = decoded;
        pageConditions.push(
          "(listened_at < ? OR (listened_at = ? AND id < ?))",
        );
        pageParams.push(cursorAt, cursorAt, cursorId);
      }
    }
    const pageWhere = pageConditions.length
      ? `WHERE ${pageConditions.join(" AND ")}`
      : "";
    const recentRows = this.ctx.sqlite
      .prepare(
        `
        SELECT *
        FROM music_listens
        ${pageWhere}
        ORDER BY listened_at DESC, id DESC
        LIMIT ?
        `,
      )
      .all(...pageParams, options.limit + 1) as RawMusicListenRow[];

    const hasMore = recentRows.length > options.limit;
    const sliced = hasMore ? recentRows.slice(0, options.limit) : recentRows;
    const recentListens = sliced.map((r) => this.mapListenRow(r));

    let nextCursor: string | null = null;
    if (hasMore && recentListens.length > 0) {
      const last = recentListens[recentListens.length - 1];
      nextCursor = encodeMusicCursor(last.listenedAt, last.id);
    }

    return {
      range,
      nowPlaying,
      totalListens: summary.total,
      estimatedMinutes:
        summary.total > 0 ? Math.round(summary.total_ms / 60_000) : 0,
      dailyListens,
      topArtists,
      topAlbums,
      topTracks,
      recentListens,
      nextCursor,
    };
  }

  private mapListenRow(r: RawMusicListenRow): MusicListenItem {
    return {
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
      artUrl: this.lookupArtworkUrl(r.artist_name, r.album_name, r.release_mbid),
      source: r.source,
    };
  }
}
