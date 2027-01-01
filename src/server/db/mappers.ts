import { randomBytes } from "node:crypto";
import type {
  ConsumptionLog,
  ConsumptionLogWithItem,
  LogSource,
  MediaItem,
  MediaItemOverrides,
  MediaKind,
  MediaProvider,
} from "../../shared/types.js";
import { resolveCanonicalExternalUrl } from "../../shared/external-url.js";
import type { OverrideResetField } from "../../shared/validation.js";
import { resolveEffectiveLogDuration } from "../log-metrics.js";
import { localPosterUrl } from "../posters.js";
import type * as schema from "./schema.js";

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

export type RawMediaItemRow = {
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
};

export type RawJoinedLogRow = {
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

export const JOINED_LOG_SELECT = `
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

export function parseJsonObject(
  raw: string | null,
): Record<string, unknown> | null {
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

export function mergeMissingMetadata(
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

export function parseTagsJson(raw: string | null | undefined): string[] {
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

export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export function slugifyManualId(title: string): string {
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

export function encodeMusicCursor(listenedAt: number, id: string): string {
  return Buffer.from(JSON.stringify([listenedAt, id]), "utf8").toString(
    "base64url",
  );
}

export function decodeMusicCursor(cursor: string): [number, string] | null {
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

export function encodeDiaryCursor(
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

export function decodeDiaryCursor(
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

export function parseOverridesJson(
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

export function serializeOverrides(
  overrides: MediaItemOverrides | null,
): string | null {
  if (!overrides || Object.keys(overrides).length === 0) return null;
  return JSON.stringify(overrides);
}

export function resolveMediaItem(base: {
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

export function mapRawMediaItemRow(row: RawMediaItemRow): MediaItem {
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

export function mapJoinedLogRow(row: RawJoinedLogRow): ConsumptionLogWithItem {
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
