import { and, desc, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type {
  ConsumptionLog,
  ConsumptionLogWithItem,
  DiaryDayGroup,
  DiaryResponse,
  GameLifetimeReference,
  ItemDetailResponse,
  ItemSuggestionResponse,
  LibraryItemSummary,
  LibraryResponse,
  LibrarySort,
  MediaItem,
  MediaItemUpstream,
  MediaKind,
} from "../../../shared/types.js";
import {
  compareSeasonEpisode,
  computeEpisodeLifetime,
  resolveEffectiveLogDuration,
} from "../../log-metrics.js";
import {
  decodeDiaryCursor,
  encodeDiaryCursor,
  escapeLike,
  JOINED_LOG_SELECT,
  mapConsumptionLogRow,
  mapJoinedLogRow,
  mapMediaItemRow,
  type CreateConsumptionLogInput,
  type DiaryFilterOptions,
  type RawJoinedLogRow,
} from "../mappers.js";
import * as schema from "../schema.js";
import type { DbContext } from "../types.js";
import type { MediaRepository } from "./media.js";

function formatDurationShort(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  const hrLabel = h === 1 ? "Hr" : "Hrs";
  const minLabel = m === 1 ? "Min" : "Mins";
  if (h > 0 && m > 0) return `${h} ${hrLabel} ${m} ${minLabel}`;
  if (h > 0) return `${h} ${hrLabel}`;
  return `${m} ${minLabel}`;
}

function formatLogUnitShort(log: ConsumptionLog): string {
  switch (log.kind) {
    case "movie": {
      const parts: string[] = [];
      if (log.progressPercent != null) parts.push(`${log.progressPercent}%`);
      if (log.durationMinutes != null) {
        parts.push(formatDurationShort(log.durationMinutes));
      }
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
        ? formatDurationShort(log.durationMinutes)
        : "Played";
    case "book": {
      if (log.pageStart != null && log.pageEnd != null) {
        return `p. ${log.pageStart}–${log.pageEnd}`;
      }
      if (log.pagesRead != null) return `${log.pagesRead}p`;
      if (log.progressPercent != null) return `${log.progressPercent}%`;
      return "Read";
    }
  }
}

export class LogsRepository {
  constructor(
    private readonly ctx: DbContext,
    private readonly media: MediaRepository,
  ) {}

  createConsumptionLog(
    input: CreateConsumptionLogInput,
    now = Date.now(),
  ): ConsumptionLogWithItem {
    const id = randomUUID();
    const row: schema.ConsumptionLogRow = {
      id,
      itemId: input.itemId,
      kind: input.kind,
      loggedAt: input.loggedAt,
      loggedDate: input.loggedDate,
      durationMinutes: input.durationMinutes,
      progressPercent: input.progressPercent,
      season: input.season,
      epStart: input.epStart,
      epEnd: input.epEnd,
      pageStart: input.pageStart,
      pageEnd: input.pageEnd,
      pagesRead: input.pagesRead,
      rating: input.rating,
      note: input.note,
      tagsJson: JSON.stringify(input.tags),
      source: input.source ?? "manual",
      createdAt: now,
      updatedAt: now,
    };

    this.ctx.db.insert(schema.consumptionLogs).values(row).run();
    this.ctx.db
      .update(schema.mediaItems)
      .set({ updatedAt: now })
      .where(eq(schema.mediaItems.id, input.itemId))
      .run();

    const created = this.getConsumptionLogById(id);
    if (!created) {
      throw new Error("Failed to reload created consumption log");
    }
    return created;
  }

  getConsumptionLogById(id: string): ConsumptionLogWithItem | null {
    const row = this.ctx.sqlite
      .prepare(`${JOINED_LOG_SELECT} WHERE l.id = ? LIMIT 1`)
      .get(id) as RawJoinedLogRow | undefined;
    return row ? mapJoinedLogRow(row) : null;
  }

  updateConsumptionLog(
    id: string,
    patch: Partial<{
      loggedAt: number;
      loggedDate: string;
      durationMinutes: number | null;
      progressPercent: number | null;
      season: number | null;
      epStart: number | null;
      epEnd: number | null;
      pageStart: number | null;
      pageEnd: number | null;
      pagesRead: number | null;
      rating: number | null;
      note: string | null;
      tags: string[];
    }>,
    now = Date.now(),
  ): ConsumptionLogWithItem | null {
    const existing = this.ctx.db
      .select()
      .from(schema.consumptionLogs)
      .where(eq(schema.consumptionLogs.id, id))
      .get();
    if (!existing) return null;

    this.ctx.db
      .update(schema.consumptionLogs)
      .set({
        loggedAt: patch.loggedAt ?? existing.loggedAt,
        loggedDate: patch.loggedDate ?? existing.loggedDate,
        durationMinutes:
          patch.durationMinutes !== undefined
            ? patch.durationMinutes
            : existing.durationMinutes,
        progressPercent:
          patch.progressPercent !== undefined
            ? patch.progressPercent
            : existing.progressPercent,
        season: patch.season !== undefined ? patch.season : existing.season,
        epStart: patch.epStart !== undefined ? patch.epStart : existing.epStart,
        epEnd: patch.epEnd !== undefined ? patch.epEnd : existing.epEnd,
        pageStart:
          patch.pageStart !== undefined ? patch.pageStart : existing.pageStart,
        pageEnd: patch.pageEnd !== undefined ? patch.pageEnd : existing.pageEnd,
        pagesRead:
          patch.pagesRead !== undefined ? patch.pagesRead : existing.pagesRead,
        rating: patch.rating !== undefined ? patch.rating : existing.rating,
        note: patch.note !== undefined ? patch.note : existing.note,
        tagsJson:
          patch.tags !== undefined
            ? JSON.stringify(patch.tags)
            : existing.tagsJson,
        updatedAt: now,
      })
      .where(eq(schema.consumptionLogs.id, id))
      .run();

    return this.getConsumptionLogById(id);
  }

  deleteConsumptionLog(id: string): boolean {
    const info = this.ctx.db
      .delete(schema.consumptionLogs)
      .where(eq(schema.consumptionLogs.id, id))
      .run();
    return info.changes > 0;
  }

  getItemSuggestion(itemId: string): ItemSuggestionResponse | null {
    const item = this.media.getMediaItemById(itemId);
    if (!item) return null;

    const latest = this.ctx.sqlite
      .prepare(
        `
        SELECT *
        FROM consumption_logs
        WHERE item_id = ?
        ORDER BY logged_date DESC, logged_at DESC, created_at DESC, id DESC
        LIMIT 1
        `,
      )
      .get(itemId) as
      | {
          logged_at: number;
          logged_date: string;
          duration_minutes: number | null;
          progress_percent: number | null;
          season: number | null;
          ep_start: number | null;
          ep_end: number | null;
          page_end: number | null;
        }
      | undefined;

    const base: ItemSuggestionResponse = {
      itemId: item.id,
      kind: item.kind,
      lastLoggedAt: latest?.logged_at ?? null,
      lastLoggedDate: latest?.logged_date ?? null,
      baselineEpisodes: item.baselineEpisodes,
      baselineSeason: item.baselineSeason,
      baselineEpisode: item.baselineEpisode,
      suggestion: {},
    };

    switch (item.kind) {
      case "movie":
        base.suggestion = {
          runtimeMinutes: item.runtimeMinutes,
          lastProgressPercent: latest?.progress_percent ?? null,
        };
        break;
      case "tv": {
        const highestTv = this.ctx.sqlite
          .prepare(
            `
            SELECT
              COALESCE(season, 1) AS season,
              COALESCE(ep_end, ep_start) AS ep_end
            FROM consumption_logs
            WHERE item_id = ? AND (ep_end IS NOT NULL OR ep_start IS NOT NULL)
            ORDER BY COALESCE(season, 1) DESC, COALESCE(ep_end, ep_start) DESC
            LIMIT 1
            `,
          )
          .get(itemId) as { season: number; ep_end: number } | undefined;

        let lastSeason = highestTv?.season ?? 1;
        let lastEp = highestTv?.ep_end ?? 0;
        if (item.baselineSeason != null && item.baselineEpisode != null) {
          if (
            !highestTv ||
            compareSeasonEpisode(
              item.baselineSeason,
              item.baselineEpisode,
              lastSeason,
              lastEp,
            ) > 0
          ) {
            lastSeason = item.baselineSeason;
            lastEp = item.baselineEpisode;
          }
        }
        const nextEp = lastEp + 1;
        base.suggestion = {
          season: lastSeason,
          epStart: nextEp,
          epEnd: nextEp,
        };
        break;
      }
      case "anime": {
        const highestAnime = this.ctx.sqlite
          .prepare(
            `
            SELECT MAX(COALESCE(ep_end, ep_start)) AS max_ep
            FROM consumption_logs
            WHERE item_id = ? AND (ep_end IS NOT NULL OR ep_start IS NOT NULL)
            `,
          )
          .get(itemId) as { max_ep: number | null } | undefined;

        const lastEp = Math.max(
          highestAnime?.max_ep ?? 0,
          item.baselineEpisodes ?? 0,
        );
        const nextEp = lastEp + 1;
        base.suggestion = {
          season: latest?.season ?? null,
          epStart: nextEp,
          epEnd: nextEp,
        };
        break;
      }
      case "game":
        base.suggestion = {
          durationMinutes: latest?.duration_minutes ?? 60,
        };
        break;
      case "book": {
        const highestBook = this.ctx.sqlite
          .prepare(
            `
            SELECT MAX(page_end) AS page_end
            FROM consumption_logs
            WHERE item_id = ? AND page_end IS NOT NULL
            `,
          )
          .get(itemId) as { page_end: number | null } | undefined;
        base.suggestion = {
          pageStart:
            highestBook?.page_end != null ? highestBook.page_end + 1 : 1,
          pageCount: item.pageCount,
        };
        break;
      }
    }

    return base;
  }

  getDiary(filters: DiaryFilterOptions): DiaryResponse {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (filters.kind !== "all") {
      conditions.push("l.kind = ?");
      params.push(filters.kind);
    }
    if (filters.tag) {
      conditions.push(
        "EXISTS (SELECT 1 FROM json_each(l.tags_json) WHERE json_each.value = ?)",
      );
      params.push(filters.tag);
    }
    if (filters.q && filters.q.trim()) {
      const pattern = `%${escapeLike(filters.q.trim().toLowerCase())}%`;
      conditions.push(
        "(lower(i.title) LIKE ? ESCAPE '\\' OR lower(coalesce(json_extract(i.overrides_json, '$.title'), '')) LIKE ? ESCAPE '\\' OR lower(coalesce(i.subtitle, '')) LIKE ? ESCAPE '\\' OR lower(coalesce(json_extract(i.overrides_json, '$.subtitle'), '')) LIKE ? ESCAPE '\\' OR lower(coalesce(l.note, '')) LIKE ? ESCAPE '\\')",
      );
      params.push(pattern, pattern, pattern, pattern, pattern);
    }
    if (filters.from) {
      conditions.push("l.logged_date >= ?");
      params.push(filters.from);
    }
    if (filters.to) {
      conditions.push("l.logged_date <= ?");
      params.push(filters.to);
    }
    if (filters.excludeIgnored) {
      conditions.push("i.ignored = 0");
    }

    const baseWhere = conditions.length
      ? `WHERE ${conditions.join(" AND ")}`
      : "";

    const countRow = this.ctx.sqlite
      .prepare(
        `
        SELECT COUNT(*) AS total
        FROM consumption_logs l
        INNER JOIN media_items i ON i.id = l.item_id
        ${baseWhere}
        `,
      )
      .get(...params) as { total: number };

    const pageConditions = [...conditions];
    const pageParams = [...params];

    if (filters.cursor) {
      const decoded = decodeDiaryCursor(filters.cursor);
      if (decoded) {
        const [cursorDate, cursorAt, cursorCreatedAt, cursorId] = decoded;
        pageConditions.push(
          "(l.logged_date, l.logged_at, l.created_at, l.id) < (?, ?, ?, ?)",
        );
        pageParams.push(cursorDate, cursorAt, cursorCreatedAt, cursorId);
      }
    }

    const pageWhere = pageConditions.length
      ? `WHERE ${pageConditions.join(" AND ")}`
      : "";

    const rows = this.ctx.sqlite
      .prepare(
        `
        ${JOINED_LOG_SELECT}
        ${pageWhere}
        ORDER BY l.logged_date DESC, l.logged_at DESC, l.created_at DESC, l.id DESC
        LIMIT ?
        `,
      )
      .all(...pageParams, filters.limit + 1) as RawJoinedLogRow[];

    const hasMore = rows.length > filters.limit;
    const sliced = hasMore ? rows.slice(0, filters.limit) : rows;
    const entries = sliced.map(mapJoinedLogRow);

    let nextCursor: string | null = null;
    if (hasMore && entries.length > 0) {
      const last = entries[entries.length - 1];
      nextCursor = encodeDiaryCursor(
        last.loggedDate,
        last.loggedAt,
        last.createdAt,
        last.id,
      );
    }

    const dayMap = new Map<string, DiaryDayGroup>();
    for (const entry of entries) {
      let group = dayMap.get(entry.loggedDate);
      if (!group) {
        group = { date: entry.loggedDate, entries: [] };
        dayMap.set(entry.loggedDate, group);
      }
      group.entries.push(entry);
    }

    const tagConditions: string[] = [];
    const tagParams: unknown[] = [];
    if (filters.kind !== "all") {
      tagConditions.push("l.kind = ?");
      tagParams.push(filters.kind);
    }
    if (filters.excludeIgnored) {
      tagConditions.push("i.ignored = 0");
    }
    const tagWhere =
      tagConditions.length > 0 ? `WHERE ${tagConditions.join(" AND ")}` : "";
    const tagRows = this.ctx.sqlite
      .prepare(
        `
        SELECT DISTINCT j.value AS tag
        FROM consumption_logs l
        INNER JOIN media_items i ON i.id = l.item_id
        JOIN json_each(l.tags_json) j
        ${tagWhere}
        ORDER BY j.value ASC
        `,
      )
      .all(...tagParams) as { tag: string }[];

    return {
      days: Array.from(dayMap.values()),
      availableTags: tagRows.map((r) => r.tag),
      nextCursor,
      totalCount: countRow.total,
    };
  }

  getLibrary(
    kind: MediaKind,
    options?: {
      q?: string;
      tag?: string;
      sort?: LibrarySort;
      excludeIgnored?: boolean;
    },
  ): LibraryResponse {
    const sort: LibrarySort = options?.sort ?? "recent";
    const excludeIgnored = Boolean(options?.excludeIgnored);
    const searchLower = options?.q?.trim().toLowerCase() || "";
    const filterTag = options?.tag?.trim().toLowerCase() || "";

    const rawItems = this.ctx.db
      .select()
      .from(schema.mediaItems)
      .where(
        excludeIgnored
          ? and(
              eq(schema.mediaItems.kind, kind),
              eq(schema.mediaItems.ignored, false),
            )
          : eq(schema.mediaItems.kind, kind),
      )
      .all();

    const itemsById = new Map<string, MediaItem>();
    for (const raw of rawItems) {
      itemsById.set(raw.id, mapMediaItemRow(raw));
    }

    const rawLogs = this.ctx.db
      .select()
      .from(schema.consumptionLogs)
      .where(eq(schema.consumptionLogs.kind, kind))
      .orderBy(
        desc(schema.consumptionLogs.loggedDate),
        desc(schema.consumptionLogs.loggedAt),
        desc(schema.consumptionLogs.createdAt),
        desc(schema.consumptionLogs.id),
      )
      .all();

    const storeLifetimeByItemId = new Map<string, number>();
    if (kind === "game") {
      const syncRows = this.ctx.sqlite
        .prepare(
          `SELECT item_id AS itemId, SUM(last_playtime_minutes) AS playtimeMinutes
           FROM game_sync_state
           WHERE item_id IS NOT NULL
           GROUP BY item_id`,
        )
        .all() as { itemId: string; playtimeMinutes: number }[];
      for (const row of syncRows) {
        if (row.playtimeMinutes > 0) {
          storeLifetimeByItemId.set(row.itemId, row.playtimeMinutes);
        }
      }
    }

    type Acc = {
      item: MediaItem;
      logCount: number;
      totalMinutes: number;
      totalEpisodes: number;
      totalPages: number;
      ratingSum: number;
      ratingCount: number;
      noteCount: number;
      latestUnit: string | null;
      lastLoggedAt: number | null;
      lastLoggedDate: string | null;
      tags: Set<string>;
      storeLifetimeMinutes: number | null;
    };

    const accMap = new Map<string, Acc>();
    for (const item of itemsById.values()) {
      accMap.set(item.id, {
        item,
        logCount: 0,
        totalMinutes: 0,
        totalEpisodes: 0,
        totalPages: 0,
        ratingSum: 0,
        ratingCount: 0,
        noteCount: 0,
        latestUnit: null,
        lastLoggedAt: null,
        lastLoggedDate: null,
        tags: new Set<string>(),
        storeLifetimeMinutes: storeLifetimeByItemId.get(item.id) ?? null,
      });
    }

    const allTagSet = new Set<string>();
    let summaryLogs = 0;
    let summaryMinutes = 0;
    let summaryEpisodes = 0;
    let summaryPages = 0;
    let summaryNotes = 0;
    let summaryRatingSum = 0;
    let summaryRatingCount = 0;

    for (const rawLog of rawLogs) {
      const acc = accMap.get(rawLog.itemId);
      if (!acc) continue;
      const log = mapConsumptionLogRow(rawLog);
      const item = acc.item;

      acc.logCount += 1;
      summaryLogs += 1;

      const epCount =
        log.epStart != null
          ? Math.max(1, (log.epEnd ?? log.epStart) - log.epStart + 1)
          : 0;
      const effectiveMinutes =
        log.durationMinutes != null
          ? log.durationMinutes
          : (log.kind === "tv" || log.kind === "anime") &&
              epCount > 0 &&
              item.runtimeMinutes != null
            ? epCount * item.runtimeMinutes
            : 0;

      acc.totalMinutes += effectiveMinutes;
      summaryMinutes += effectiveMinutes;
      acc.totalEpisodes += epCount;
      summaryEpisodes += epCount;

      const pages = log.pagesRead ?? 0;
      acc.totalPages += pages;
      summaryPages += pages;

      if (log.rating != null) {
        acc.ratingSum += log.rating;
        acc.ratingCount += 1;
        summaryRatingSum += log.rating;
        summaryRatingCount += 1;
      }

      if (acc.lastLoggedAt == null) {
        acc.lastLoggedAt = log.loggedAt;
        acc.lastLoggedDate = log.loggedDate;
        acc.latestUnit = formatLogUnitShort(log);
      }

      for (const t of log.tags) {
        acc.tags.add(t);
        allTagSet.add(t);
      }

      const trimmedNote = log.note?.trim();
      if (trimmedNote) {
        acc.noteCount += 1;
        summaryNotes += 1;
      }
    }

    let items: LibraryItemSummary[] = Array.from(accMap.values()).map((acc) => ({
      item: acc.item,
      logCount: acc.logCount,
      totalMinutes: acc.totalMinutes,
      totalEpisodes: acc.totalEpisodes,
      totalPages: acc.totalPages,
      averageRating:
        acc.ratingCount > 0
          ? Math.round((acc.ratingSum / acc.ratingCount) * 10) / 10
          : null,
      ratingCount: acc.ratingCount,
      noteCount: acc.noteCount,
      latestUnit: acc.latestUnit,
      lastLoggedAt: acc.lastLoggedAt,
      lastLoggedDate: acc.lastLoggedDate,
      tags: Array.from(acc.tags).sort(),
      storeLifetimeMinutes: acc.storeLifetimeMinutes,
    }));

    if (searchLower) {
      items = items.filter((entry) => {
        if (entry.item.title.toLowerCase().includes(searchLower)) return true;
        if (entry.item.subtitle?.toLowerCase().includes(searchLower)) return true;
        if (entry.tags.some((t) => t.includes(searchLower))) return true;
        return false;
      });
    }

    if (filterTag) {
      items = items.filter((entry) => entry.tags.includes(filterTag));
    }

    const metricWeight = (entry: LibraryItemSummary): number => {
      switch (kind) {
        case "game":
          return Math.max(
            entry.totalMinutes,
            entry.storeLifetimeMinutes ?? 0,
          );
        case "book":
          return entry.totalPages;
        case "tv":
        case "anime":
          return entry.totalEpisodes + (entry.item.baselineEpisodes ?? 0);
        case "movie":
          return entry.totalMinutes || entry.logCount;
      }
    };

    items.sort((a, b) => {
      switch (sort) {
        case "time": {
          const diff = metricWeight(b) - metricWeight(a);
          if (diff !== 0) return diff;
          return (b.lastLoggedAt ?? 0) - (a.lastLoggedAt ?? 0);
        }
        case "rating": {
          const ra = a.averageRating ?? -1;
          const rb = b.averageRating ?? -1;
          if (rb !== ra) return rb - ra;
          return (b.lastLoggedAt ?? 0) - (a.lastLoggedAt ?? 0);
        }
        case "logs": {
          if (b.logCount !== a.logCount) return b.logCount - a.logCount;
          return (b.lastLoggedAt ?? 0) - (a.lastLoggedAt ?? 0);
        }
        case "title":
          return a.item.title.localeCompare(b.item.title, undefined, {
            sensitivity: "base",
          });
        case "recent":
        default: {
          const ta = a.lastLoggedAt ?? a.item.updatedAt;
          const tb = b.lastLoggedAt ?? b.item.updatedAt;
          if (tb !== ta) return tb - ta;
          return a.item.title.localeCompare(b.item.title);
        }
      }
    });

    return {
      kind,
      summary: {
        totalItems: accMap.size,
        totalLogs: summaryLogs,
        totalMinutes: summaryMinutes,
        totalEpisodes: summaryEpisodes,
        totalPages: summaryPages,
        notesCount: summaryNotes,
        ratedCount: summaryRatingCount,
        averageRating:
          summaryRatingCount > 0
            ? Math.round((summaryRatingSum / summaryRatingCount) * 10) / 10
            : null,
      },
      availableTags: Array.from(allTagSet).sort(),
      items,
    };
  }

  getItemDetail(itemId: string): ItemDetailResponse | null {
    const rawItem = this.ctx.db
      .select()
      .from(schema.mediaItems)
      .where(eq(schema.mediaItems.id, itemId))
      .get();
    if (!rawItem) return null;

    const item = mapMediaItemRow(rawItem);
    const upstream: MediaItemUpstream = {
      title: rawItem.title,
      subtitle: rawItem.subtitle,
      year: rawItem.year,
      posterUrl: rawItem.posterUrl,
      runtimeMinutes: rawItem.runtimeMinutes,
      pageCount: rawItem.pageCount,
      episodeCount: rawItem.episodeCount,
    };

    const logRows = this.ctx.db
      .select()
      .from(schema.consumptionLogs)
      .where(eq(schema.consumptionLogs.itemId, itemId))
      .orderBy(
        desc(schema.consumptionLogs.loggedDate),
        desc(schema.consumptionLogs.season),
        desc(schema.consumptionLogs.epEnd),
        desc(schema.consumptionLogs.pageEnd),
        desc(schema.consumptionLogs.loggedAt),
        desc(schema.consumptionLogs.createdAt),
        desc(schema.consumptionLogs.id),
      )
      .all();

    const logs = logRows.map((row) => {
      const mapped = mapConsumptionLogRow(row);
      return {
        ...mapped,
        durationMinutes: resolveEffectiveLogDuration(mapped, item),
      };
    });

    let totalMinutes = 0;
    let totalEpisodes = 0;
    let totalPages = 0;
    let ratingSum = 0;
    let ratingCount = 0;
    let firstLoggedAt: number | null = null;
    let lastLoggedAt: number | null = null;

    for (const log of logs) {
      if (log.durationMinutes != null) {
        totalMinutes += log.durationMinutes;
      }
      if (log.epStart != null && log.epEnd != null) {
        totalEpisodes += log.epEnd - log.epStart + 1;
      } else if (log.epStart != null) {
        totalEpisodes += 1;
      }
      if (log.pagesRead != null) {
        totalPages += log.pagesRead;
      }
      if (log.rating != null) {
        ratingSum += log.rating;
        ratingCount += 1;
      }
      if (firstLoggedAt == null || log.loggedAt < firstLoggedAt) {
        firstLoggedAt = log.loggedAt;
      }
      if (lastLoggedAt == null || log.loggedAt > lastLoggedAt) {
        lastLoggedAt = log.loggedAt;
      }
    }

    const syncRows = this.ctx.db
      .select()
      .from(schema.gameSyncState)
      .where(eq(schema.gameSyncState.itemId, itemId))
      .all();

    const storeLifetime: GameLifetimeReference[] = syncRows.map((row) => ({
      platform: row.platform,
      externalGameId: row.externalGameId,
      playtimeMinutes: row.lastPlaytimeMinutes,
      lastPlayedAt: row.lastPlayedAt,
      syncedAt: row.syncedAt,
    }));

    const episodeLifetime = computeEpisodeLifetime(item, logs);

    return {
      item,
      upstream,
      totals: {
        logCount: logs.length,
        totalMinutes,
        totalEpisodes,
        totalPages,
        averageRating:
          ratingCount > 0
            ? Math.round((ratingSum / ratingCount) * 100) / 100
            : null,
        ratingCount,
        firstLoggedAt,
        lastLoggedAt,
      },
      storeLifetime,
      episodeLifetime,
      logs,
    };
  }

  getRecentLogsForFeed(
    limit = 50,
    options?: { excludeIgnored?: boolean },
  ): ConsumptionLogWithItem[] {
    const where = options?.excludeIgnored ? "WHERE i.ignored = 0" : "";
    const rows = this.ctx.sqlite
      .prepare(
        `
        ${JOINED_LOG_SELECT}
        ${where}
        ORDER BY l.logged_at DESC, l.created_at DESC, l.id DESC
        LIMIT ?
        `,
      )
      .all(limit) as RawJoinedLogRow[];
    return rows.map(mapJoinedLogRow);
  }
}
