import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { and, desc, eq, gte, isNull, lte } from "drizzle-orm";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import {
  LIBRARY_SECTIONS,
  type ApiTokenSummary,
  type ArtworkStatus,
  type ConsumptionLog,
  type ConsumptionLogWithItem,
  type DailyActivityPoint,
  type DailyMusicPoint,
  type DiaryDayGroup,
  type DiaryResponse,
  type ExportSnapshotResponse,
  type GameLifetimeReference,
  type GameNowPlayingInfo,
  type GameSyncPlatform,
  type IgnoredMediaItemSummary,
  type ItemDetailResponse,
  type ItemSuggestionResponse,
  type LibraryItemSummary,
  type LibraryResponse,
  type LibrarySection,
  type LibrarySort,
  type LogSource,
  type MediaItem,
  type MediaItemOverrides,
  type MediaItemUpstream,
  type MediaKind,
  type MediaProvider,
  type MusicAnalyticsResponse,
  type MusicListenItem,
  type MusicNowPlayingInfo,
  type MusicSource,
  type NowPlayingResponse,
  type OverviewKpis,
  type OverviewResponse,
  type ProfileSettings,
  type RankedMusicStat,
  type TimeRange,
  type TokenScope,
  type TopGameStat,
  type TrackedGameCandidate,
} from "../shared/types.js";
import {
  formatDateInTimezone,
  getRangeStartDate,
  listDateStringsBetween,
  resolveTimezone,
} from "./dates.js";
import {
  compareSeasonEpisode,
  computeEpisodeLifetime,
  resolveEffectiveLogDuration,
} from "./log-metrics.js";
import { localPosterUrl } from "./posters.js";
import * as schema from "./schema.js";
import {
  resolveCanonicalExternalUrl,
  resolveGameNowPlayingExternalUrl,
} from "../shared/external-url.js";
import type { OverrideResetField } from "../shared/validation.js";

export type ScrobblDrizzleDb = BetterSQLite3Database<typeof schema>;

function parseJsonObject(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function mergeMissingMetadata(
  existing: Record<string, unknown> | null,
  incoming: Record<string, unknown> | null | undefined,
): Record<string, unknown> | null {
  if (!existing && !incoming) return null;
  if (!incoming) return existing;
  if (!existing) return { ...incoming };

  const merged: Record<string, unknown> = { ...existing };
  for (const [key, value] of Object.entries(incoming)) {
    const current = merged[key];
    const isEmpty =
      current === undefined ||
      current === null ||
      (typeof current === "string" && current.trim() === "");
    if (isEmpty && value !== undefined) {
      merged[key] = value;
    }
  }
  return merged;
}

function parseTagsJson(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((tag): tag is string => typeof tag === "string")
      : [];
  } catch {
    return [];
  }
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function slugifyManualId(title: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  const suffix = randomBytes(4).toString("hex");
  return `manual-${base || "item"}-${suffix}`;
}

export function normalizeMusicTrackKey(
  artistName: string,
  trackName: string,
): string {
  const norm = (value: string) =>
    value.trim().toLowerCase().replace(/\s+/g, " ");
  return `${norm(artistName)}::${norm(trackName)}`;
}

export function normalizeArtworkAlbumKey(
  artistName: string,
  albumName: string,
): string {
  const norm = (value: string) =>
    value.trim().toLowerCase().replace(/\s+/g, " ");
  return `${norm(artistName)}::${norm(albumName)}`;
}

function encodeMusicCursor(listenedAt: number, id: string): string {
  return Buffer.from(JSON.stringify([listenedAt, id]), "utf8").toString(
    "base64url",
  );
}

function decodeMusicCursor(cursor: string): [number, string] | null {
  try {
    const parsed = JSON.parse(
      Buffer.from(cursor, "base64url").toString("utf8"),
    );
    if (
      Array.isArray(parsed) &&
      parsed.length === 2 &&
      typeof parsed[0] === "number" &&
      typeof parsed[1] === "string"
    ) {
      return [parsed[0], parsed[1]];
    }
    return null;
  } catch {
    return null;
  }
}

function parseOverridesJson(
  raw: string | null | undefined,
): MediaItemOverrides | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    const obj = parsed as Record<string, unknown>;
    const overrides: MediaItemOverrides = {};
    if (typeof obj.title === "string" && obj.title.trim()) {
      overrides.title = obj.title;
    }
    if ("subtitle" in obj) {
      overrides.subtitle = typeof obj.subtitle === "string" ? obj.subtitle : null;
    }
    if ("year" in obj) {
      overrides.year = typeof obj.year === "number" ? obj.year : null;
    }
    if ("localPoster" in obj) {
      overrides.localPoster =
        typeof obj.localPoster === "string" && obj.localPoster.trim()
          ? obj.localPoster
          : null;
    }
    if ("posterUrl" in obj) {
      overrides.posterUrl =
        typeof obj.posterUrl === "string" && obj.posterUrl.trim()
          ? obj.posterUrl
          : null;
    }
    if ("runtimeMinutes" in obj) {
      overrides.runtimeMinutes =
        typeof obj.runtimeMinutes === "number" ? obj.runtimeMinutes : null;
    }
    if ("pageCount" in obj) {
      overrides.pageCount =
        typeof obj.pageCount === "number" ? obj.pageCount : null;
    }
    if ("episodeCount" in obj) {
      overrides.episodeCount =
        typeof obj.episodeCount === "number" ? obj.episodeCount : null;
    }
    return Object.keys(overrides).length > 0 ? overrides : null;
  } catch {
    return null;
  }
}

function serializeOverrides(
  overrides: MediaItemOverrides | null,
): string | null {
  if (!overrides || Object.keys(overrides).length === 0) return null;
  return JSON.stringify(overrides);
}

function resolveMediaItem(base: {
  id: string;
  kind: MediaKind;
  provider: MediaProvider;
  externalId: string;
  title: string;
  subtitle: string | null;
  year: number | null;
  posterUrl: string | null;
  localPoster: string | null;
  runtimeMinutes: number | null;
  pageCount: number | null;
  episodeCount: number | null;
  baselineEpisodes: number | null;
  baselineSeason: number | null;
  baselineEpisode: number | null;
  metadataJson: string | null;
  overridesJson: string | null;
  ignored: boolean | number;
  createdAt: number;
  updatedAt: number;
}): MediaItem {
  const overrides = parseOverridesJson(base.overridesJson);
  const localPoster =
    overrides && "localPoster" in overrides
      ? (overrides.localPoster ?? null)
      : base.localPoster;

  let posterUrl: string | null;
  if (localPoster) {
    posterUrl = localPosterUrl(localPoster);
  } else if (overrides && "posterUrl" in overrides) {
    posterUrl = overrides.posterUrl ?? null;
  } else {
    posterUrl = base.posterUrl;
  }

  const metadata = parseJsonObject(base.metadataJson);

  return {
    id: base.id,
    kind: base.kind,
    provider: base.provider,
    externalId: base.externalId,
    title: overrides?.title ?? base.title,
    subtitle:
      overrides && "subtitle" in overrides
        ? (overrides.subtitle ?? null)
        : base.subtitle,
    year:
      overrides && "year" in overrides ? (overrides.year ?? null) : base.year,
    posterUrl,
    localPoster,
    runtimeMinutes:
      overrides && "runtimeMinutes" in overrides
        ? (overrides.runtimeMinutes ?? null)
        : base.runtimeMinutes,
    pageCount:
      overrides && "pageCount" in overrides
        ? (overrides.pageCount ?? null)
        : base.pageCount,
    episodeCount:
      overrides && "episodeCount" in overrides
        ? (overrides.episodeCount ?? null)
        : base.episodeCount,
    baselineEpisodes: base.baselineEpisodes,
    baselineSeason: base.baselineSeason,
    baselineEpisode: base.baselineEpisode,
    externalUrl: resolveCanonicalExternalUrl({
      kind: base.kind,
      provider: base.provider,
      externalId: base.externalId,
      metadata,
    }),
    metadata,
    overrides,
    ignored: Boolean(base.ignored),
    createdAt: base.createdAt,
    updatedAt: base.updatedAt,
  };
}

export function mapMediaItemRow(row: schema.MediaItemRow): MediaItem {
  return resolveMediaItem(row);
}

export function mapConsumptionLogRow(
  row: schema.ConsumptionLogRow,
): ConsumptionLog {
  return {
    id: row.id,
    itemId: row.itemId,
    kind: row.kind,
    loggedAt: row.loggedAt,
    loggedDate: row.loggedDate,
    durationMinutes: row.durationMinutes,
    progressPercent: row.progressPercent,
    season: row.season,
    epStart: row.epStart,
    epEnd: row.epEnd,
    pageStart: row.pageStart,
    pageEnd: row.pageEnd,
    pagesRead: row.pagesRead,
    rating: row.rating,
    note: row.note,
    tags: parseTagsJson(row.tagsJson),
    source: row.source,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

type RawJoinedLogRow = {
  log_id: string;
  log_item_id: string;
  log_kind: MediaKind;
  log_logged_at: number;
  log_logged_date: string;
  log_duration_minutes: number | null;
  log_progress_percent: number | null;
  log_season: number | null;
  log_ep_start: number | null;
  log_ep_end: number | null;
  log_page_start: number | null;
  log_page_end: number | null;
  log_pages_read: number | null;
  log_rating: number | null;
  log_note: string | null;
  log_tags_json: string;
  log_source: LogSource;
  log_created_at: number;
  log_updated_at: number;
  item_id: string;
  item_kind: MediaKind;
  item_provider: MediaProvider;
  item_external_id: string;
  item_title: string;
  item_subtitle: string | null;
  item_year: number | null;
  item_poster_url: string | null;
  item_local_poster: string | null;
  item_runtime_minutes: number | null;
  item_page_count: number | null;
  item_episode_count: number | null;
  item_baseline_episodes: number | null;
  item_baseline_season: number | null;
  item_baseline_episode: number | null;
  item_metadata_json: string | null;
  item_overrides_json: string | null;
  item_ignored: number;
  item_created_at: number;
  item_updated_at: number;
};

const JOINED_LOG_SELECT = `
  SELECT
    l.id AS log_id,
    l.item_id AS log_item_id,
    l.kind AS log_kind,
    l.logged_at AS log_logged_at,
    l.logged_date AS log_logged_date,
    l.duration_minutes AS log_duration_minutes,
    l.progress_percent AS log_progress_percent,
    l.season AS log_season,
    l.ep_start AS log_ep_start,
    l.ep_end AS log_ep_end,
    l.page_start AS log_page_start,
    l.page_end AS log_page_end,
    l.pages_read AS log_pages_read,
    l.rating AS log_rating,
    l.note AS log_note,
    l.tags_json AS log_tags_json,
    l.source AS log_source,
    l.created_at AS log_created_at,
    l.updated_at AS log_updated_at,
    i.id AS item_id,
    i.kind AS item_kind,
    i.provider AS item_provider,
    i.external_id AS item_external_id,
    i.title AS item_title,
    i.subtitle AS item_subtitle,
    i.year AS item_year,
    i.poster_url AS item_poster_url,
    i.local_poster AS item_local_poster,
    i.runtime_minutes AS item_runtime_minutes,
    i.page_count AS item_page_count,
    i.episode_count AS item_episode_count,
    i.baseline_episodes AS item_baseline_episodes,
    i.baseline_season AS item_baseline_season,
    i.baseline_episode AS item_baseline_episode,
    i.metadata_json AS item_metadata_json,
    i.overrides_json AS item_overrides_json,
    i.ignored AS item_ignored,
    i.created_at AS item_created_at,
    i.updated_at AS item_updated_at
  FROM consumption_logs l
  INNER JOIN media_items i ON i.id = l.item_id
`;

function mapJoinedLogRow(row: RawJoinedLogRow): ConsumptionLogWithItem {
  const item = resolveMediaItem({
    id: row.item_id,
    kind: row.item_kind,
    provider: row.item_provider,
    externalId: row.item_external_id,
    title: row.item_title,
    subtitle: row.item_subtitle,
    year: row.item_year,
    posterUrl: row.item_poster_url,
    localPoster: row.item_local_poster,
    runtimeMinutes: row.item_runtime_minutes,
    pageCount: row.item_page_count,
    episodeCount: row.item_episode_count,
    baselineEpisodes: row.item_baseline_episodes,
    baselineSeason: row.item_baseline_season,
    baselineEpisode: row.item_baseline_episode,
    metadataJson: row.item_metadata_json,
    overridesJson: row.item_overrides_json,
    ignored: Boolean(row.item_ignored),
    createdAt: row.item_created_at,
    updatedAt: row.item_updated_at,
  });

  return {
    id: row.log_id,
    itemId: row.log_item_id,
    kind: row.log_kind,
    loggedAt: row.log_logged_at,
    loggedDate: row.log_logged_date,
    durationMinutes: resolveEffectiveLogDuration(
      {
        kind: row.log_kind,
        durationMinutes: row.log_duration_minutes,
        epStart: row.log_ep_start,
        epEnd: row.log_ep_end,
      },
      item,
    ),
    progressPercent: row.log_progress_percent,
    season: row.log_season,
    epStart: row.log_ep_start,
    epEnd: row.log_ep_end,
    pageStart: row.log_page_start,
    pageEnd: row.log_page_end,
    pagesRead: row.log_pages_read,
    rating: row.log_rating,
    note: row.log_note,
    tags: parseTagsJson(row.log_tags_json),
    source: row.log_source,
    createdAt: row.log_created_at,
    updatedAt: row.log_updated_at,
    item,
  };
}

function encodeDiaryCursor(
  loggedDate: string,
  loggedAt: number,
  createdAt: number,
  id: string,
): string {
  return Buffer.from(
    JSON.stringify([loggedDate, loggedAt, createdAt, id]),
    "utf8",
  ).toString("base64url");
}

function decodeDiaryCursor(
  cursor: string,
): [string, number, number, string] | null {
  try {
    const parsed = JSON.parse(
      Buffer.from(cursor, "base64url").toString("utf8"),
    );
    if (
      Array.isArray(parsed) &&
      parsed.length === 4 &&
      typeof parsed[0] === "string" &&
      typeof parsed[1] === "number" &&
      typeof parsed[2] === "number" &&
      typeof parsed[3] === "string"
    ) {
      return [parsed[0], parsed[1], parsed[2], parsed[3]];
    }
    return null;
  } catch {
    return null;
  }
}

export type UpsertMediaItemInput = {
  kind: MediaKind;
  provider: MediaProvider;
  externalId?: string;
  title: string;
  subtitle?: string | null;
  year?: number | null;
  posterUrl?: string | null;
  runtimeMinutes?: number | null;
  pageCount?: number | null;
  episodeCount?: number | null;
  metadata?: Record<string, unknown> | null;
};

export type UpdateMediaItemPatch = {
  title?: string;
  subtitle?: string | null;
  year?: number | null;
  posterUrl?: string | null;
  runtimeMinutes?: number | null;
  pageCount?: number | null;
  episodeCount?: number | null;
  baselineEpisodes?: number | null;
  baselineSeason?: number | null;
  baselineEpisode?: number | null;
  metadata?: Record<string, unknown> | null;
  ignored?: boolean;
  resetFields?: OverrideResetField[];
  resetAll?: boolean;
};

export type CreateConsumptionLogInput = {
  itemId: string;
  kind: MediaKind;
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
  source?: LogSource;
};

export type DiaryFilterOptions = {
  kind: "all" | MediaKind;
  tag?: string;
  q?: string;
  from?: string;
  to?: string;
  cursor?: string;
  limit: number;
  excludeIgnored?: boolean;
};

export class ScrobblDatabase {
  readonly sqlite: Database.Database;
  readonly db: ScrobblDrizzleDb;

  constructor(databasePath: string, migrationsFolder = resolve("drizzle")) {
    mkdirSync(dirname(resolve(databasePath)), { recursive: true });
    this.sqlite = new Database(databasePath, { timeout: 5000 });
    this.sqlite.pragma("foreign_keys = ON");
    this.sqlite.pragma("busy_timeout = 5000");
    this.sqlite.pragma("cache_size = -8000");
    this.sqlite.pragma("journal_mode = WAL");
    this.sqlite.pragma("synchronous = FULL");
    this.db = drizzle(this.sqlite, { schema });
    migrate(this.db, { migrationsFolder });
  }

  ping(): boolean {
    const row = this.sqlite.prepare("SELECT 1 AS ok").get() as
      | { ok: number }
      | undefined;
    return row?.ok === 1;
  }

  findActiveTokenByHash(tokenHash: string): schema.ApiTokenRow | undefined {
    return this.db
      .select()
      .from(schema.apiTokens)
      .where(
        and(
          eq(schema.apiTokens.tokenHash, tokenHash),
          isNull(schema.apiTokens.revokedAt),
        ),
      )
      .get();
  }

  touchTokenLastUsed(id: string, now = Date.now()): void {
    this.db
      .update(schema.apiTokens)
      .set({ lastUsedAt: now })
      .where(eq(schema.apiTokens.id, id))
      .run();
  }

  getSetting<T = unknown>(key: string): T | null {
    const row = this.db
      .select()
      .from(schema.appSettings)
      .where(eq(schema.appSettings.key, key))
      .get();
    if (!row) return null;
    try {
      return JSON.parse(row.valueJson) as T;
    } catch {
      return null;
    }
  }

  setSetting(key: string, value: unknown, now = Date.now()): void {
    const valueJson = JSON.stringify(value);
    this.db
      .insert(schema.appSettings)
      .values({ key, valueJson, updatedAt: now })
      .onConflictDoUpdate({
        target: schema.appSettings.key,
        set: { valueJson, updatedAt: now },
      })
      .run();
  }

  deleteSetting(key: string): void {
    this.db
      .delete(schema.appSettings)
      .where(eq(schema.appSettings.key, key))
      .run();
  }

  listApiTokens(): ApiTokenSummary[] {
    const rows = this.db
      .select()
      .from(schema.apiTokens)
      .orderBy(desc(schema.apiTokens.createdAt))
      .all();
    return rows.map((row) => ({
      id: row.id,
      label: row.label,
      scope: row.scope,
      tokenPrefix: row.tokenPrefix,
      createdAt: row.createdAt,
      lastUsedAt: row.lastUsedAt,
      revokedAt: row.revokedAt,
    }));
  }

  createApiTokenRecord(
    input: {
      label: string;
      scope: TokenScope;
      tokenHash: string;
      tokenPrefix: string;
    },
    now = Date.now(),
  ): ApiTokenSummary {
    const id = randomUUID();
    const row: schema.ApiTokenRow = {
      id,
      label: input.label,
      scope: input.scope,
      tokenHash: input.tokenHash,
      tokenPrefix: input.tokenPrefix,
      createdAt: now,
      lastUsedAt: null,
      revokedAt: null,
    };
    this.db.insert(schema.apiTokens).values(row).run();
    return {
      id: row.id,
      label: row.label,
      scope: row.scope,
      tokenPrefix: row.tokenPrefix,
      createdAt: row.createdAt,
      lastUsedAt: row.lastUsedAt,
      revokedAt: row.revokedAt,
    };
  }

  revokeApiToken(id: string, now = Date.now()): boolean {
    const info = this.db
      .update(schema.apiTokens)
      .set({ revokedAt: now })
      .where(
        and(eq(schema.apiTokens.id, id), isNull(schema.apiTokens.revokedAt)),
      )
      .run();
    return info.changes > 0;
  }

  getProfileSettings(defaultTimezone = "UTC"): ProfileSettings {
    const stored = this.getSetting<Partial<ProfileSettings>>("profile");
    const rawVisible = Array.isArray(stored?.visibleLibraries)
      ? stored.visibleLibraries.filter((s): s is LibrarySection =>
          (LIBRARY_SECTIONS as readonly string[]).includes(s),
        )
      : null;
    const visibleLibraries: LibrarySection[] =
      rawVisible !== null
        ? LIBRARY_SECTIONS.filter((s) => rawVisible.includes(s))
        : [...LIBRARY_SECTIONS];
    return {
      displayName: stored?.displayName?.trim() || "Scrobbl",
      username: stored?.username?.trim() || "owner",
      bio: stored?.bio ?? "",
      timezone: resolveTimezone(stored?.timezone || defaultTimezone),
      hideIgnoredItems: Boolean(stored?.hideIgnoredItems),
      visibleLibraries,
    };
  }

  updateProfileSettings(
    patch: Partial<ProfileSettings>,
    defaultTimezone = "UTC",
    now = Date.now(),
  ): ProfileSettings {
    const current = this.getProfileSettings(defaultTimezone);
    const nextVisible =
      patch.visibleLibraries !== undefined
        ? LIBRARY_SECTIONS.filter((s) => patch.visibleLibraries!.includes(s))
        : current.visibleLibraries;
    const next: ProfileSettings = {
      displayName: patch.displayName ?? current.displayName,
      username: patch.username ?? current.username,
      bio: patch.bio ?? current.bio,
      timezone: patch.timezone
        ? resolveTimezone(patch.timezone)
        : current.timezone,
      hideIgnoredItems:
        patch.hideIgnoredItems !== undefined
          ? Boolean(patch.hideIgnoredItems)
          : current.hideIgnoredItems,
      visibleLibraries: nextVisible,
    };
    this.setSetting("profile", next, now);
    return next;
  }

  getMediaItemById(id: string): MediaItem | null {
    const row = this.db
      .select()
      .from(schema.mediaItems)
      .where(eq(schema.mediaItems.id, id))
      .get();
    return row ? mapMediaItemRow(row) : null;
  }

  findMediaItemByExternal(
    provider: MediaProvider,
    kind: MediaKind,
    externalId: string,
  ): MediaItem | null {
    const row = this.db
      .select()
      .from(schema.mediaItems)
      .where(
        and(
          eq(schema.mediaItems.provider, provider),
          eq(schema.mediaItems.kind, kind),
          eq(schema.mediaItems.externalId, externalId),
        ),
      )
      .get();
    return row ? mapMediaItemRow(row) : null;
  }

  searchLocalMediaItems(
    kind: MediaKind,
    query: string,
    limit = 10,
  ): MediaItem[] {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return [];
    const escaped = escapeLike(trimmed);
    const containsPattern = `%${escaped}%`;
    const prefixPattern = `${escaped}%`;

    const rows = this.sqlite
      .prepare(
        `
        SELECT *
        FROM media_items
        WHERE kind = ?
          AND (
            lower(title) LIKE ? ESCAPE '\\'
            OR lower(coalesce(json_extract(overrides_json, '$.title'), '')) LIKE ? ESCAPE '\\'
            OR lower(coalesce(subtitle, '')) LIKE ? ESCAPE '\\'
            OR lower(coalesce(json_extract(overrides_json, '$.subtitle'), '')) LIKE ? ESCAPE '\\'
          )
        ORDER BY
          CASE
            WHEN lower(coalesce(json_extract(overrides_json, '$.title'), title)) = ? THEN 0
            WHEN lower(title) = ? THEN 0
            WHEN lower(coalesce(json_extract(overrides_json, '$.title'), title)) LIKE ? ESCAPE '\\' THEN 1
            WHEN lower(title) LIKE ? ESCAPE '\\' THEN 1
            ELSE 2
          END,
          updated_at DESC
        LIMIT ?
        `,
      )
      .all(
        kind,
        containsPattern,
        containsPattern,
        containsPattern,
        containsPattern,
        trimmed,
        trimmed,
        prefixPattern,
        prefixPattern,
        limit,
      ) as {
      id: string;
      kind: MediaKind;
      provider: MediaProvider;
      external_id: string;
      title: string;
      subtitle: string | null;
      year: number | null;
      poster_url: string | null;
      local_poster: string | null;
      runtime_minutes: number | null;
      page_count: number | null;
      episode_count: number | null;
      baseline_episodes: number | null;
      baseline_season: number | null;
      baseline_episode: number | null;
      metadata_json: string | null;
      overrides_json: string | null;
      ignored: number;
      created_at: number;
      updated_at: number;
    }[];

    return rows.map((row) =>
      resolveMediaItem({
        id: row.id,
        kind: row.kind,
        provider: row.provider,
        externalId: row.external_id,
        title: row.title,
        subtitle: row.subtitle,
        year: row.year,
        posterUrl: row.poster_url,
        localPoster: row.local_poster,
        runtimeMinutes: row.runtime_minutes,
        pageCount: row.page_count,
        episodeCount: row.episode_count,
        baselineEpisodes: row.baseline_episodes,
        baselineSeason: row.baseline_season,
        baselineEpisode: row.baseline_episode,
        metadataJson: row.metadata_json,
        overridesJson: row.overrides_json,
        ignored: Boolean(row.ignored),
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }),
    );
  }

  upsertMediaItem(input: UpsertMediaItemInput, now = Date.now()): MediaItem {
    const externalId =
      input.externalId?.trim() ||
      (input.provider === "manual"
        ? slugifyManualId(input.title)
        : slugifyManualId(input.title));

    const existing = this.db
      .select()
      .from(schema.mediaItems)
      .where(
        and(
          eq(schema.mediaItems.provider, input.provider),
          eq(schema.mediaItems.kind, input.kind),
          eq(schema.mediaItems.externalId, externalId),
        ),
      )
      .get();

    if (existing) {
      // Only refresh upstream base columns — user overrides and local posters are preserved.
      const mergedMetadata = mergeMissingMetadata(
        parseJsonObject(existing.metadataJson),
        input.metadata,
      );
      const next = {
        title: input.title || existing.title,
        subtitle:
          input.subtitle !== undefined ? input.subtitle : existing.subtitle,
        year: input.year !== undefined ? input.year : existing.year,
        posterUrl: existing.posterUrl ?? (input.posterUrl ?? null),
        runtimeMinutes:
          existing.runtimeMinutes ?? (input.runtimeMinutes ?? null),
        pageCount: existing.pageCount ?? (input.pageCount ?? null),
        episodeCount: existing.episodeCount ?? (input.episodeCount ?? null),
        metadataJson: mergedMetadata ? JSON.stringify(mergedMetadata) : null,
        updatedAt: now,
      };
      this.db
        .update(schema.mediaItems)
        .set(next)
        .where(eq(schema.mediaItems.id, existing.id))
        .run();
      return mapMediaItemRow({ ...existing, ...next });
    }

    const id = randomUUID();
    const row: schema.MediaItemRow = {
      id,
      kind: input.kind,
      provider: input.provider,
      externalId,
      title: input.title,
      subtitle: input.subtitle ?? null,
      year: input.year ?? null,
      posterUrl: input.posterUrl ?? null,
      localPoster: null,
      runtimeMinutes: input.runtimeMinutes ?? null,
      pageCount: input.pageCount ?? null,
      episodeCount: input.episodeCount ?? null,
      baselineEpisodes: null,
      baselineSeason: null,
      baselineEpisode: null,
      metadataJson: input.metadata ? JSON.stringify(input.metadata) : null,
      overridesJson: null,
      ignored: false,
      createdAt: now,
      updatedAt: now,
    };

    this.db.insert(schema.mediaItems).values(row).run();
    return mapMediaItemRow(row);
  }

  applyMediaItemOverrides(
    id: string,
    patch: UpdateMediaItemPatch,
    now = Date.now(),
  ): { item: MediaItem; removedLocalPoster: string | null } | null {
    const existing = this.db
      .select()
      .from(schema.mediaItems)
      .where(eq(schema.mediaItems.id, id))
      .get();
    if (!existing) return null;

    const currentOverrides = parseOverridesJson(existing.overridesJson) ?? {};
    const prevLocalPoster =
      currentOverrides.localPoster ?? existing.localPoster ?? null;

    const nextOverrides: MediaItemOverrides = patch.resetAll
      ? {}
      : { ...currentOverrides };

    if (!patch.resetAll && patch.resetFields) {
      for (const field of patch.resetFields) {
        if (field === "poster") {
          delete nextOverrides.posterUrl;
          delete nextOverrides.localPoster;
        } else {
          delete nextOverrides[field];
        }
      }
    }

    if (patch.title !== undefined) {
      if (patch.title === existing.title) {
        delete nextOverrides.title;
      } else {
        nextOverrides.title = patch.title;
      }
    }
    if (patch.subtitle !== undefined) {
      if (patch.subtitle === existing.subtitle) {
        delete nextOverrides.subtitle;
      } else {
        nextOverrides.subtitle = patch.subtitle;
      }
    }
    if (patch.year !== undefined) {
      if (patch.year === existing.year) {
        delete nextOverrides.year;
      } else {
        nextOverrides.year = patch.year;
      }
    }
    if (patch.posterUrl !== undefined) {
      delete nextOverrides.localPoster;
      if (patch.posterUrl === existing.posterUrl) {
        delete nextOverrides.posterUrl;
      } else {
        nextOverrides.posterUrl = patch.posterUrl;
      }
    }
    if (patch.runtimeMinutes !== undefined) {
      if (patch.runtimeMinutes === existing.runtimeMinutes) {
        delete nextOverrides.runtimeMinutes;
      } else {
        nextOverrides.runtimeMinutes = patch.runtimeMinutes;
      }
    }
    if (patch.pageCount !== undefined) {
      if (patch.pageCount === existing.pageCount) {
        delete nextOverrides.pageCount;
      } else {
        nextOverrides.pageCount = patch.pageCount;
      }
    }
    if (patch.episodeCount !== undefined) {
      if (patch.episodeCount === existing.episodeCount) {
        delete nextOverrides.episodeCount;
      } else {
        nextOverrides.episodeCount = patch.episodeCount;
      }
    }

    const nextLocalPoster = nextOverrides.localPoster ?? null;
    const removedLocalPoster =
      prevLocalPoster && prevLocalPoster !== nextLocalPoster
        ? prevLocalPoster
        : null;

    const nextBaselineEpisodes =
      patch.baselineEpisodes !== undefined
        ? patch.baselineEpisodes
        : existing.baselineEpisodes;
    const clearingBaseline =
      patch.baselineEpisodes === null &&
      patch.baselineSeason === undefined &&
      patch.baselineEpisode === undefined;
    const nextBaselineSeason = clearingBaseline
      ? null
      : patch.baselineSeason !== undefined
        ? patch.baselineSeason
        : existing.baselineSeason;
    const nextBaselineEpisode = clearingBaseline
      ? null
      : patch.baselineEpisode !== undefined
        ? patch.baselineEpisode
        : existing.baselineEpisode;

    const next = {
      localPoster: nextLocalPoster,
      baselineEpisodes: nextBaselineEpisodes,
      baselineSeason: nextBaselineSeason,
      baselineEpisode: nextBaselineEpisode,
      metadataJson:
        patch.metadata !== undefined
          ? patch.metadata
            ? JSON.stringify(patch.metadata)
            : null
          : existing.metadataJson,
      overridesJson: serializeOverrides(nextOverrides),
      ignored: patch.ignored !== undefined ? patch.ignored : existing.ignored,
      updatedAt: now,
    };

    this.db
      .update(schema.mediaItems)
      .set(next)
      .where(eq(schema.mediaItems.id, id))
      .run();

    return {
      item: mapMediaItemRow({ ...existing, ...next }),
      removedLocalPoster,
    };
  }

  updateMediaItem(
    id: string,
    patch: UpdateMediaItemPatch,
    now = Date.now(),
  ): MediaItem | null {
    return this.applyMediaItemOverrides(id, patch, now)?.item ?? null;
  }

  setMediaItemIgnored(
    id: string,
    ignored: boolean,
    now = Date.now(),
  ): MediaItem | null {
    const existing = this.db
      .select()
      .from(schema.mediaItems)
      .where(eq(schema.mediaItems.id, id))
      .get();
    if (!existing) return null;

    if (existing.ignored === ignored) {
      return mapMediaItemRow(existing);
    }

    const next = {
      ignored,
      updatedAt: now,
    };
    this.db
      .update(schema.mediaItems)
      .set(next)
      .where(eq(schema.mediaItems.id, id))
      .run();
    return mapMediaItemRow({ ...existing, ...next });
  }

  countIgnoredMediaItems(): number {
    const row = this.sqlite
      .prepare("SELECT COUNT(*) AS count FROM media_items WHERE ignored = 1")
      .get() as { count: number };
    return row.count;
  }

  getInstanceCounts(): {
    mediaItemsCount: number;
    consumptionLogsCount: number;
    musicListensCount: number;
    activeTokensCount: number;
  } {
    const row = this.sqlite
      .prepare(
        `SELECT
          (SELECT COUNT(*) FROM media_items) AS mediaItemsCount,
          (SELECT COUNT(*) FROM consumption_logs) AS consumptionLogsCount,
          (SELECT COUNT(*) FROM music_listens) AS musicListensCount,
          (SELECT COUNT(*) FROM api_tokens WHERE revoked_at IS NULL) AS activeTokensCount`,
      )
      .get() as {
      mediaItemsCount: number;
      consumptionLogsCount: number;
      musicListensCount: number;
      activeTokensCount: number;
    };
    return row;
  }

  listIgnoredMediaItems(): IgnoredMediaItemSummary[] {
    const rows = this.sqlite
      .prepare(
        `
        SELECT
          i.*,
          COUNT(l.id) AS log_count,
          MAX(l.logged_at) AS last_logged_at
        FROM media_items i
        LEFT JOIN consumption_logs l ON l.item_id = i.id
        WHERE i.ignored = 1
        GROUP BY i.id
        ORDER BY i.updated_at DESC, i.title ASC
        `,
      )
      .all() as {
      id: string;
      kind: MediaKind;
      provider: MediaProvider;
      external_id: string;
      title: string;
      subtitle: string | null;
      year: number | null;
      poster_url: string | null;
      local_poster: string | null;
      runtime_minutes: number | null;
      page_count: number | null;
      episode_count: number | null;
      baseline_episodes: number | null;
      baseline_season: number | null;
      baseline_episode: number | null;
      metadata_json: string | null;
      overrides_json: string | null;
      ignored: number;
      created_at: number;
      updated_at: number;
      log_count: number;
      last_logged_at: number | null;
    }[];

    return rows.map((row) => ({
      item: resolveMediaItem({
        id: row.id,
        kind: row.kind,
        provider: row.provider,
        externalId: row.external_id,
        title: row.title,
        subtitle: row.subtitle,
        year: row.year,
        posterUrl: row.poster_url,
        localPoster: row.local_poster,
        runtimeMinutes: row.runtime_minutes,
        pageCount: row.page_count,
        episodeCount: row.episode_count,
        baselineEpisodes: row.baseline_episodes,
        baselineSeason: row.baseline_season,
        baselineEpisode: row.baseline_episode,
        metadataJson: row.metadata_json,
        overridesJson: row.overrides_json,
        ignored: Boolean(row.ignored),
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }),
      logCount: row.log_count,
      lastLoggedAt: row.last_logged_at,
    }));
  }

  listUnignoredGameSyncStates(): TrackedGameCandidate[] {
    const rows = this.sqlite
      .prepare(
        `
        SELECT
          g.platform AS platform,
          g.external_game_id AS external_game_id,
          g.item_id AS item_id,
          g.game_name AS game_name,
          g.last_playtime_minutes AS last_playtime_minutes,
          g.last_played_at AS last_played_at
        FROM game_sync_state g
        LEFT JOIN media_items i ON i.id = g.item_id
        WHERE g.item_id IS NULL OR COALESCE(i.ignored, 0) = 0
        ORDER BY COALESCE(g.last_played_at, 0) DESC, g.last_playtime_minutes DESC, g.game_name ASC
        `,
      )
      .all() as {
      platform: GameSyncPlatform;
      external_game_id: string;
      item_id: string | null;
      game_name: string;
      last_playtime_minutes: number;
      last_played_at: number | null;
    }[];

    return rows.map((row) => ({
      platform: row.platform,
      externalGameId: row.external_game_id,
      itemId: row.item_id,
      gameName: row.game_name,
      playtimeMinutes: row.last_playtime_minutes,
      lastPlayedAt: row.last_played_at,
    }));
  }

  findMediaItemBySteamAppId(appId: string): MediaItem | null {
    const byManual = this.findMediaItemByExternal(
      "manual",
      "game",
      `steam:${appId}`,
    );
    if (byManual) return byManual;

    const row = this.sqlite
      .prepare(
        `
        SELECT *
        FROM media_items
        WHERE kind = 'game'
          AND json_extract(metadata_json, '$.steamAppId') = ?
        LIMIT 1
        `,
      )
      .get(appId) as
      | {
          id: string;
          kind: MediaKind;
          provider: MediaProvider;
          external_id: string;
          title: string;
          subtitle: string | null;
          year: number | null;
          poster_url: string | null;
          local_poster: string | null;
          runtime_minutes: number | null;
          page_count: number | null;
          episode_count: number | null;
          baseline_episodes: number | null;
          baseline_season: number | null;
          baseline_episode: number | null;
          metadata_json: string | null;
          overrides_json: string | null;
          ignored: number;
          created_at: number;
          updated_at: number;
        }
      | undefined;

    if (!row) return null;
    return resolveMediaItem({
      id: row.id,
      kind: row.kind,
      provider: row.provider,
      externalId: row.external_id,
      title: row.title,
      subtitle: row.subtitle,
      year: row.year,
      posterUrl: row.poster_url,
      localPoster: row.local_poster,
      runtimeMinutes: row.runtime_minutes,
      pageCount: row.page_count,
      episodeCount: row.episode_count,
      baselineEpisodes: row.baseline_episodes,
      baselineSeason: row.baseline_season,
      baselineEpisode: row.baseline_episode,
      metadataJson: row.metadata_json,
      overridesJson: row.overrides_json,
      ignored: Boolean(row.ignored),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    });
  }

  findMediaItemByEpicArtifactId(artifactId: string): MediaItem | null {
    const byManual = this.findMediaItemByExternal(
      "manual",
      "game",
      `epic:${artifactId}`,
    );
    if (byManual) return byManual;

    const row = this.sqlite
      .prepare(
        `
        SELECT *
        FROM media_items
        WHERE kind = 'game'
          AND json_extract(metadata_json, '$.epicArtifactId') = ?
        LIMIT 1
        `,
      )
      .get(artifactId) as
      | {
          id: string;
          kind: MediaKind;
          provider: MediaProvider;
          external_id: string;
          title: string;
          subtitle: string | null;
          year: number | null;
          poster_url: string | null;
          local_poster: string | null;
          runtime_minutes: number | null;
          page_count: number | null;
          episode_count: number | null;
          baseline_episodes: number | null;
          baseline_season: number | null;
          baseline_episode: number | null;
          metadata_json: string | null;
          overrides_json: string | null;
          ignored: number;
          created_at: number;
          updated_at: number;
        }
      | undefined;

    if (!row) return null;
    return resolveMediaItem({
      id: row.id,
      kind: row.kind,
      provider: row.provider,
      externalId: row.external_id,
      title: row.title,
      subtitle: row.subtitle,
      year: row.year,
      posterUrl: row.poster_url,
      localPoster: row.local_poster,
      runtimeMinutes: row.runtime_minutes,
      pageCount: row.page_count,
      episodeCount: row.episode_count,
      baselineEpisodes: row.baseline_episodes,
      baselineSeason: row.baseline_season,
      baselineEpisode: row.baseline_episode,
      metadataJson: row.metadata_json,
      overridesJson: row.overrides_json,
      ignored: Boolean(row.ignored),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    });
  }

  setMediaItemBaseline(
    id: string,
    baseline: {
      baselineEpisodes: number | null;
      baselineSeason: number | null;
      baselineEpisode: number | null;
    },
    now = Date.now(),
  ): MediaItem | null {
    const existing = this.db
      .select()
      .from(schema.mediaItems)
      .where(eq(schema.mediaItems.id, id))
      .get();
    if (!existing) return null;

    const next = {
      baselineEpisodes: baseline.baselineEpisodes,
      baselineSeason: baseline.baselineSeason,
      baselineEpisode: baseline.baselineEpisode,
      updatedAt: now,
    };
    this.db
      .update(schema.mediaItems)
      .set(next)
      .where(eq(schema.mediaItems.id, id))
      .run();
    return mapMediaItemRow({ ...existing, ...next });
  }

  listAniListItemsMissingRuntime(): Array<{ id: string; externalId: string }> {
    const rows = this.sqlite
      .prepare(
        `
        SELECT id, external_id
        FROM media_items
        WHERE provider = 'anilist' AND kind = 'anime' AND runtime_minutes IS NULL
        `,
      )
      .all() as { id: string; external_id: string }[];

    return rows
      .filter((row) => /^\d+$/.test(row.external_id))
      .map((row) => ({ id: row.id, externalId: row.external_id }));
  }

  backfillItemRuntimeAndLogs(
    id: string,
    runtimeMinutes: number,
    now = Date.now(),
  ): MediaItem | null {
    if (!Number.isFinite(runtimeMinutes) || runtimeMinutes <= 0) return null;
    const rounded = Math.round(runtimeMinutes);

    return this.sqlite.transaction(() => {
      const existing = this.db
        .select()
        .from(schema.mediaItems)
        .where(eq(schema.mediaItems.id, id))
        .get();
      if (!existing) return null;

      const nextRuntime = existing.runtimeMinutes ?? rounded;
      if (existing.runtimeMinutes == null) {
        this.db
          .update(schema.mediaItems)
          .set({ runtimeMinutes: nextRuntime, updatedAt: now })
          .where(eq(schema.mediaItems.id, id))
          .run();
      }

      const resolved = mapMediaItemRow({
        ...existing,
        runtimeMinutes: nextRuntime,
        updatedAt: existing.runtimeMinutes == null ? now : existing.updatedAt,
      });

      const effectivePerEp = resolved.runtimeMinutes;
      if (effectivePerEp != null && effectivePerEp > 0) {
        this.sqlite
          .prepare(
            `
            UPDATE consumption_logs
            SET duration_minutes = (COALESCE(ep_end, ep_start) - ep_start + 1) * ?,
                updated_at = ?
            WHERE item_id = ?
              AND kind IN ('anime', 'tv')
              AND duration_minutes IS NULL
              AND ep_start IS NOT NULL
            `,
          )
          .run(effectivePerEp, now, id);
      }

      return resolved;
    })();
  }

  listIgdbItemsMissingUrl(): Array<{ id: string; externalId: string }> {
    const rows = this.sqlite
      .prepare(
        `
        SELECT id, external_id, metadata_json
        FROM media_items
        WHERE provider = 'igdb' AND kind = 'game'
        `,
      )
      .all() as {
      id: string;
      external_id: string;
      metadata_json: string | null;
    }[];

    const missing: Array<{ id: string; externalId: string }> = [];
    for (const row of rows) {
      if (!/^\d+$/.test(row.external_id)) continue;
      const meta = parseJsonObject(row.metadata_json);
      const hasUrl =
        typeof meta?.url === "string" &&
        (meta.url.trim().startsWith("https://") ||
          meta.url.trim().startsWith("http://"));
      const hasSlug =
        typeof meta?.slug === "string" && meta.slug.trim().length > 0;
      if (!hasUrl && !hasSlug) {
        missing.push({ id: row.id, externalId: row.external_id });
      }
    }
    return missing;
  }

  mergeMediaItemMetadata(
    id: string,
    patch: Record<string, unknown>,
    now = Date.now(),
  ): MediaItem | null {
    const existing = this.db
      .select()
      .from(schema.mediaItems)
      .where(eq(schema.mediaItems.id, id))
      .get();
    if (!existing) return null;

    const merged = mergeMissingMetadata(
      parseJsonObject(existing.metadataJson),
      patch,
    );
    const nextMetadataJson = merged ? JSON.stringify(merged) : null;
    if (nextMetadataJson === existing.metadataJson) {
      return mapMediaItemRow(existing);
    }

    const next = {
      metadataJson: nextMetadataJson,
      updatedAt: now,
    };
    this.db
      .update(schema.mediaItems)
      .set(next)
      .where(eq(schema.mediaItems.id, id))
      .run();
    return mapMediaItemRow({ ...existing, ...next });
  }

  setItemLocalPoster(
    id: string,
    filename: string,
    now = Date.now(),
  ): { item: MediaItem; removedLocalPoster: string | null } | null {
    const existing = this.db
      .select()
      .from(schema.mediaItems)
      .where(eq(schema.mediaItems.id, id))
      .get();
    if (!existing) return null;

    const currentOverrides = parseOverridesJson(existing.overridesJson) ?? {};
    const prevLocalPoster =
      currentOverrides.localPoster ?? existing.localPoster ?? null;

    const nextOverrides: MediaItemOverrides = { ...currentOverrides };
    delete nextOverrides.posterUrl;
    nextOverrides.localPoster = filename;

    const next = {
      localPoster: filename,
      overridesJson: serializeOverrides(nextOverrides),
      updatedAt: now,
    };

    this.db
      .update(schema.mediaItems)
      .set(next)
      .where(eq(schema.mediaItems.id, id))
      .run();

    return {
      item: mapMediaItemRow({ ...existing, ...next }),
      removedLocalPoster:
        prevLocalPoster && prevLocalPoster !== filename ? prevLocalPoster : null,
    };
  }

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

    this.db.insert(schema.consumptionLogs).values(row).run();
    this.db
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
    const row = this.sqlite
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
    const existing = this.db
      .select()
      .from(schema.consumptionLogs)
      .where(eq(schema.consumptionLogs.id, id))
      .get();
    if (!existing) return null;

    this.db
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
    const info = this.db
      .delete(schema.consumptionLogs)
      .where(eq(schema.consumptionLogs.id, id))
      .run();
    return info.changes > 0;
  }

  getItemSuggestion(itemId: string): ItemSuggestionResponse | null {
    const item = this.getMediaItemById(itemId);
    if (!item) return null;

    const latest = this.sqlite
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
        const highestTv = this.sqlite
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
        const highestAnime = this.sqlite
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
        const highestBook = this.sqlite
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

  getNowPlaying(
    now = Date.now(),
    options?: { excludeIgnored?: boolean },
  ): NowPlayingResponse {
    const musicRow = this.db
      .select()
      .from(schema.musicNowPlaying)
      .where(eq(schema.musicNowPlaying.id, 1))
      .get();

    const music: MusicNowPlayingInfo | null =
      musicRow && musicRow.expiresAt > now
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

    const gameRow = this.db
      .select()
      .from(schema.gameNowPlaying)
      .where(eq(schema.gameNowPlaying.id, 1))
      .get();

    let linkedGameItem: MediaItem | null = null;
    if (gameRow && gameRow.active) {
      if (gameRow.itemId) {
        linkedGameItem = this.getMediaItemById(gameRow.itemId);
      } else if (gameRow.externalGameId) {
        if (gameRow.platform === "steam") {
          linkedGameItem = this.findMediaItemBySteamAppId(
            gameRow.externalGameId,
          );
        } else if (gameRow.platform === "epic") {
          linkedGameItem = this.findMediaItemByEpicArtifactId(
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

  lookupArtworkUrl(
    artistName: string,
    albumName: string | null,
    releaseMbid: string | null,
  ): string | null {
    if (releaseMbid) {
      const byMbid = this.db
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
      const byAlbum = this.db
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

  getOverview(
    range: TimeRange,
    defaultTimezone = "Asia/Kolkata",
    now = Date.now(),
    options?: { excludeIgnored?: boolean },
  ): OverviewResponse {
    const profile = this.getProfileSettings(defaultTimezone);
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

    const kpiRows = this.sqlite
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
    const musicKpi = this.sqlite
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

    // Daily activity map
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

    const dailyLogWhere = logDateFilter;
    const dailyLogRows = this.sqlite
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
        ${dailyLogWhere}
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

    const dailyMusicRows = this.sqlite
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

    // Recent media logs (last 12 in range, or overall when range = all)
    const recentLogsWhere = logDateFilter;
    const recentLogRows = this.sqlite
      .prepare(
        `
        ${JOINED_LOG_SELECT}
        ${recentLogsWhere}
        ORDER BY l.logged_date DESC, l.logged_at DESC, l.created_at DESC, l.id DESC
        LIMIT 12
        `,
      )
      .all(...logDateParams) as RawJoinedLogRow[];
    const recentLogs = recentLogRows.map(mapJoinedLogRow);

    // Top games by minutes played in range
    const topGamesConditions = ["l.kind = 'game'", ...logConditions];
    const topGamesWhere = `WHERE ${topGamesConditions.join(" AND ")}`;
    const topGameRows = this.sqlite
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
      .all(...logDateParams) as {
      id: string;
      kind: MediaKind;
      provider: MediaProvider;
      external_id: string;
      title: string;
      subtitle: string | null;
      year: number | null;
      poster_url: string | null;
      local_poster: string | null;
      runtime_minutes: number | null;
      page_count: number | null;
      episode_count: number | null;
      baseline_episodes: number | null;
      baseline_season: number | null;
      baseline_episode: number | null;
      metadata_json: string | null;
      overrides_json: string | null;
      ignored: number;
      created_at: number;
      updated_at: number;
      total_minutes: number;
      sessions: number;
      last_played_at: number;
    }[];

    const topGames: TopGameStat[] = topGameRows.map((row) => ({
      item: resolveMediaItem({
        id: row.id,
        kind: row.kind,
        provider: row.provider,
        externalId: row.external_id,
        title: row.title,
        subtitle: row.subtitle,
        year: row.year,
        posterUrl: row.poster_url,
        localPoster: row.local_poster,
        runtimeMinutes: row.runtime_minutes,
        pageCount: row.page_count,
        episodeCount: row.episode_count,
        baselineEpisodes: row.baseline_episodes,
        baselineSeason: row.baseline_season,
        baselineEpisode: row.baseline_episode,
        metadataJson: row.metadata_json,
        overridesJson: row.overrides_json,
        ignored: Boolean(row.ignored),
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }),
      totalMinutes: row.total_minutes,
      sessions: row.sessions,
      lastPlayedAt: row.last_played_at,
    }));

    // Music snapshot
    const recentListenRows = this.sqlite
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
      artUrl: this.lookupArtworkUrl(r.artist_name, r.album_name, r.release_mbid),
      source: r.source,
    }));

    const topArtists = (
      this.sqlite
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
      this.sqlite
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
      this.sqlite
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
      artUrl: this.lookupArtworkUrl(r.artist_name, r.name, r.release_mbid),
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

    const countRow = this.sqlite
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

    const rows = this.sqlite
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

    // Group entries by loggedDate preserving descending order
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
    const tagRows = this.sqlite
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

    const rawItems = this.db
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

    const rawLogs = this.db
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
      const syncRows = this.sqlite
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

    const formatDurationShort = (minutes: number): string => {
      const safe = Math.max(0, Math.round(minutes));
      const h = Math.floor(safe / 60);
      const m = safe % 60;
      const hrLabel = h === 1 ? "Hr" : "Hrs";
      const minLabel = m === 1 ? "Min" : "Mins";
      if (h > 0 && m > 0) return `${h} ${hrLabel} ${m} ${minLabel}`;
      if (h > 0) return `${h} ${hrLabel}`;
      return `${m} ${minLabel}`;
    };

    const formatLogUnitShort = (log: ConsumptionLog): string => {
      switch (log.kind) {
        case "movie": {
          const parts: string[] = [];
          if (log.progressPercent != null) parts.push(`${log.progressPercent}%`);
          if (log.durationMinutes != null)
            parts.push(formatDurationShort(log.durationMinutes));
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
    };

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
    const rawItem = this.db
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

    const logRows = this.db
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

    const syncRows = this.db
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
    const rows = this.sqlite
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

  getExportSnapshot(
    defaultTimezone = "Asia/Kolkata",
  ): ExportSnapshotResponse {
    const profile = this.getProfileSettings(defaultTimezone);
    const mediaItemRows = this.db
      .select()
      .from(schema.mediaItems)
      .orderBy(desc(schema.mediaItems.updatedAt))
      .all();

    const logRows = this.db
      .select()
      .from(schema.consumptionLogs)
      .orderBy(
        desc(schema.consumptionLogs.loggedAt),
        desc(schema.consumptionLogs.createdAt),
        desc(schema.consumptionLogs.id),
      )
      .all();

    const musicRows = this.db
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

  getGameSyncState(
    platform: GameSyncPlatform,
    externalGameId: string,
  ): schema.GameSyncStateRow | undefined {
    return this.db
      .select()
      .from(schema.gameSyncState)
      .where(
        and(
          eq(schema.gameSyncState.platform, platform),
          eq(schema.gameSyncState.externalGameId, externalGameId),
        ),
      )
      .get();
  }

  listGameSyncStates(platform: GameSyncPlatform): schema.GameSyncStateRow[] {
    return this.db
      .select()
      .from(schema.gameSyncState)
      .where(eq(schema.gameSyncState.platform, platform))
      .all();
  }

  countGameSyncStates(platform: GameSyncPlatform): number {
    const row = this.sqlite
      .prepare(
        "SELECT COUNT(*) AS count FROM game_sync_state WHERE platform = ?",
      )
      .get(platform) as { count: number };
    return row.count;
  }

  getLatestGameSyncTimestamp(platform: GameSyncPlatform): number | null {
    const row = this.sqlite
      .prepare(
        "SELECT MAX(synced_at) AS latest FROM game_sync_state WHERE platform = ?",
      )
      .get(platform) as { latest: number | null };
    return row.latest ?? null;
  }

  upsertGameSyncState(input: {
    platform: GameSyncPlatform;
    externalGameId: string;
    itemId: string | null;
    gameName: string;
    lastPlaytimeMinutes: number;
    lastPlayedAt: number | null;
    syncedAt: number;
  }): schema.GameSyncStateRow {
    const existing = this.getGameSyncState(
      input.platform,
      input.externalGameId,
    );
    if (existing) {
      const next = {
        itemId: input.itemId ?? existing.itemId,
        gameName: input.gameName || existing.gameName,
        lastPlaytimeMinutes: input.lastPlaytimeMinutes,
        lastPlayedAt: input.lastPlayedAt ?? existing.lastPlayedAt,
        syncedAt: input.syncedAt,
      };
      this.db
        .update(schema.gameSyncState)
        .set(next)
        .where(eq(schema.gameSyncState.id, existing.id))
        .run();
      return { ...existing, ...next };
    }

    const row: schema.GameSyncStateRow = {
      id: randomUUID(),
      platform: input.platform,
      externalGameId: input.externalGameId,
      itemId: input.itemId,
      gameName: input.gameName,
      lastPlaytimeMinutes: input.lastPlaytimeMinutes,
      lastPlayedAt: input.lastPlayedAt,
      syncedAt: input.syncedAt,
    };
    this.db.insert(schema.gameSyncState).values(row).run();
    return row;
  }

  findRecentAutoSyncedLog(
    itemId: string,
    source: GameSyncPlatform,
    minUpdatedAt: number,
  ): schema.ConsumptionLogRow | undefined {
    return this.db
      .select()
      .from(schema.consumptionLogs)
      .where(
        and(
          eq(schema.consumptionLogs.itemId, itemId),
          eq(schema.consumptionLogs.source, source),
          gte(schema.consumptionLogs.updatedAt, minUpdatedAt),
        ),
      )
      .orderBy(desc(schema.consumptionLogs.updatedAt))
      .get();
  }

  getRawGameNowPlaying(): schema.GameNowPlayingRow | undefined {
    return this.db
      .select()
      .from(schema.gameNowPlaying)
      .where(eq(schema.gameNowPlaying.id, 1))
      .get();
  }

  setGameNowPlaying(input: {
    platform: GameSyncPlatform;
    externalGameId: string | null;
    itemId: string | null;
    gameName: string;
    posterUrl: string | null;
    startedAt: number | null;
    updatedAt: number;
    active: boolean;
  }): void {
    this.db
      .insert(schema.gameNowPlaying)
      .values({ id: 1, ...input })
      .onConflictDoUpdate({
        target: schema.gameNowPlaying.id,
        set: input,
      })
      .run();
  }

  hasDuplicateListen(
    normKey: string,
    listenedAt: number,
    windowMs = 120_000,
  ): boolean {
    const row = this.db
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
    this.db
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
    const dupStmt = this.sqlite.prepare(
      `
      SELECT 1 FROM music_listens
      WHERE norm_key = ? AND listened_at BETWEEN ? AND ?
      LIMIT 1
      `,
    );
    const insertStmt = this.sqlite.prepare(
      `
      INSERT INTO music_listens (
        id, listened_at, listened_date, track_name, artist_name, album_name,
        duration_ms, recording_mbid, release_mbid, artist_mbid, source, norm_key, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
    );

    return this.sqlite.transaction(() => {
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
    this.db
      .insert(schema.musicNowPlaying)
      .values({ id: 1, ...input })
      .onConflictDoUpdate({
        target: schema.musicNowPlaying.id,
        set: input,
      })
      .run();
  }

  clearMusicNowPlayingIfMatching(normKey: string): void {
    const current = this.db
      .select()
      .from(schema.musicNowPlaying)
      .where(eq(schema.musicNowPlaying.id, 1))
      .get();
    if (!current) return;
    if (
      normalizeMusicTrackKey(current.artistName, current.trackName) === normKey
    ) {
      this.db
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
    const current = this.db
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
      this.db
        .update(schema.musicNowPlaying)
        .set({ artUrl })
        .where(eq(schema.musicNowPlaying.id, 1))
        .run();
    }
  }

  getArtworkCache(cacheKey: string): schema.ArtworkCacheRow | undefined {
    return this.db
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
    this.db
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
    const result = this.db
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
    const rows = this.sqlite
      .prepare(
        `
        SELECT *
        FROM music_listens
        ${where}
        ORDER BY listened_at DESC, id DESC
        LIMIT ?
        `,
      )
      .all(...params, options.count) as {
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
    }[];

    return rows.map((r) => ({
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
    }));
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
    const profile = this.getProfileSettings(defaultTimezone);
    const startDate = getRangeStartDate(range, profile.timezone, now);
    const todayDate = formatDateInTimezone(now, profile.timezone);
    const nowPlaying = this.getNowPlaying(now).music;

    const dateWhere = startDate ? "WHERE listened_date >= ?" : "";
    const dateParams = startDate ? [startDate] : [];

    const summary = this.sqlite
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
    const dailyRows = this.sqlite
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
      this.sqlite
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
      this.sqlite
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
      this.sqlite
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
    const recentRows = this.sqlite
      .prepare(
        `
        SELECT *
        FROM music_listens
        ${pageWhere}
        ORDER BY listened_at DESC, id DESC
        LIMIT ?
        `,
      )
      .all(...pageParams, options.limit + 1) as {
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
    }[];

    const hasMore = recentRows.length > options.limit;
    const sliced = hasMore ? recentRows.slice(0, options.limit) : recentRows;
    const recentListens: MusicListenItem[] = sliced.map((r) => ({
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
    }));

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

  close(): void {
    this.sqlite.close();
  }
}
