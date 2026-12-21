import type {
  ConsumptionLog,
  EpisodeLifetimeReference,
  MediaItem,
  MediaKind,
} from "../shared/types.js";

export const DEFAULT_TV_EPISODE_MINUTES = 45;
export const DEFAULT_ANIME_EPISODE_MINUTES = 24;

export class HttpError extends Error {
  readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.name = "HttpError";
  }
}

export type LogMetricInput = {
  completed?: boolean;
  durationMinutes?: number | null;
  progressPercent?: number | null;
  season?: number | null;
  epStart?: number | null;
  epEnd?: number | null;
  pageStart?: number | null;
  pageEnd?: number | null;
  pagesRead?: number | null;
};

export type NormalizedLogMetrics = {
  durationMinutes: number | null;
  progressPercent: number | null;
  season: number | null;
  epStart: number | null;
  epEnd: number | null;
  pageStart: number | null;
  pageEnd: number | null;
  pagesRead: number | null;
};

function roundPercent(value: number): number {
  return Math.min(100, Math.max(0, Math.round(value * 10) / 10));
}

export function normalizeLogMetrics(
  kind: MediaKind,
  item: Pick<MediaItem, "runtimeMinutes" | "pageCount">,
  input: LogMetricInput,
): NormalizedLogMetrics {
  const empty: NormalizedLogMetrics = {
    durationMinutes: null,
    progressPercent: null,
    season: null,
    epStart: null,
    epEnd: null,
    pageStart: null,
    pageEnd: null,
    pagesRead: null,
  };

  switch (kind) {
    case "movie": {
      let durationMinutes = input.durationMinutes ?? null;
      let progressPercent = input.progressPercent ?? null;

      if (input.completed) {
        progressPercent = 100;
        if (durationMinutes == null && item.runtimeMinutes != null) {
          durationMinutes = item.runtimeMinutes;
        }
      } else {
        if (
          durationMinutes != null &&
          progressPercent == null &&
          item.runtimeMinutes != null &&
          item.runtimeMinutes > 0
        ) {
          progressPercent = roundPercent(
            (durationMinutes / item.runtimeMinutes) * 100,
          );
        } else if (
          progressPercent != null &&
          durationMinutes == null &&
          item.runtimeMinutes != null &&
          item.runtimeMinutes > 0
        ) {
          durationMinutes = Math.max(
            1,
            Math.round((progressPercent / 100) * item.runtimeMinutes),
          );
        }
      }

      if (durationMinutes == null && progressPercent == null) {
        throw new HttpError(
          400,
          "Movie logs require durationMinutes, progressPercent, or completed",
        );
      }

      return {
        ...empty,
        durationMinutes,
        progressPercent,
      };
    }

    case "tv": {
      const season = input.season ?? 1;
      const epStart = input.epStart ?? null;
      const epEnd = input.epEnd ?? epStart;
      if (epStart == null || epEnd == null) {
        throw new HttpError(400, "TV logs require epStart");
      }
      if (epEnd < epStart) {
        throw new HttpError(
          400,
          "epEnd must be greater than or equal to epStart",
        );
      }
      const epCount = epEnd - epStart + 1;
      const durationMinutes =
        input.durationMinutes != null
          ? input.durationMinutes
          : item.runtimeMinutes != null && item.runtimeMinutes > 0
            ? epCount * item.runtimeMinutes
            : null;
      return {
        ...empty,
        durationMinutes,
        season,
        epStart,
        epEnd,
      };
    }

    case "anime": {
      const season = input.season ?? null;
      const epStart = input.epStart ?? null;
      const epEnd = input.epEnd ?? epStart;
      if (epStart == null || epEnd == null) {
        throw new HttpError(400, "Anime logs require epStart");
      }
      if (epEnd < epStart) {
        throw new HttpError(
          400,
          "epEnd must be greater than or equal to epStart",
        );
      }
      const epCount = epEnd - epStart + 1;
      const durationMinutes =
        input.durationMinutes != null
          ? input.durationMinutes
          : item.runtimeMinutes != null && item.runtimeMinutes > 0
            ? epCount * item.runtimeMinutes
            : null;
      return {
        ...empty,
        durationMinutes,
        season,
        epStart,
        epEnd,
      };
    }

    case "game": {
      const durationMinutes = input.durationMinutes ?? null;
      if (durationMinutes == null || durationMinutes < 1) {
        throw new HttpError(400, "Game logs require durationMinutes");
      }
      return {
        ...empty,
        durationMinutes,
      };
    }

    case "book": {
      const pageStart = input.pageStart ?? null;
      const pageEnd = input.pageEnd ?? null;
      let pagesRead = input.pagesRead ?? null;
      let progressPercent = input.progressPercent ?? null;

      if ((pageStart != null) !== (pageEnd != null)) {
        throw new HttpError(
          400,
          "Provide both pageStart and pageEnd for a book page range",
        );
      }

      if (pageStart != null && pageEnd != null) {
        if (pageEnd < pageStart) {
          throw new HttpError(
            400,
            "pageEnd must be greater than or equal to pageStart",
          );
        }
        if (pagesRead == null) {
          pagesRead = pageEnd - pageStart + 1;
        }
        if (
          progressPercent == null &&
          item.pageCount != null &&
          item.pageCount > 0
        ) {
          progressPercent = roundPercent((pageEnd / item.pageCount) * 100);
        }
      }

      if (pagesRead == null && progressPercent == null) {
        throw new HttpError(
          400,
          "Book logs require a page range, pagesRead, or progressPercent",
        );
      }

      return {
        ...empty,
        pageStart,
        pageEnd,
        pagesRead,
        progressPercent,
      };
    }
  }
}

export function resolveEffectiveLogDuration(
  log: Pick<ConsumptionLog, "kind" | "durationMinutes" | "epStart" | "epEnd">,
  item: Pick<MediaItem, "runtimeMinutes">,
): number | null {
  if (log.durationMinutes != null) return log.durationMinutes;
  if (
    (log.kind === "anime" || log.kind === "tv") &&
    log.epStart != null &&
    item.runtimeMinutes != null &&
    item.runtimeMinutes > 0
  ) {
    const epEnd = log.epEnd ?? log.epStart;
    const epCount = Math.max(1, epEnd - log.epStart + 1);
    return epCount * item.runtimeMinutes;
  }
  return null;
}

export function countPriorSeasonEpisodes(
  metadata: Record<string, unknown> | null | undefined,
  beforeSeason: number,
): number | null {
  if (beforeSeason <= 1) return 0;
  const rawSeasons = metadata?.seasons;
  if (!Array.isArray(rawSeasons)) return null;

  const bySeason = new Map<number, number>();
  for (const entry of rawSeasons) {
    if (!entry || typeof entry !== "object") continue;
    const rec = entry as Record<string, unknown>;
    const num = rec.seasonNumber;
    const count = rec.episodeCount;
    if (
      typeof num === "number" &&
      Number.isInteger(num) &&
      num >= 1 &&
      typeof count === "number" &&
      Number.isInteger(count) &&
      count > 0
    ) {
      bySeason.set(num, count);
    }
  }

  let total = 0;
  for (let s = 1; s < beforeSeason; s += 1) {
    const count = bySeason.get(s);
    if (count == null) return null;
    total += count;
  }
  return total;
}

export function compareSeasonEpisode(
  aSeason: number,
  aEpisode: number,
  bSeason: number,
  bEpisode: number,
): number {
  if (aSeason !== bSeason) return aSeason - bSeason;
  return aEpisode - bEpisode;
}

function mergeIntervalCount(intervals: Array<[number, number]>): number {
  const valid = intervals
    .filter(([start, end]) => Number.isFinite(start) && Number.isFinite(end) && end >= start)
    .sort((a, b) => (a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1]));

  if (valid.length === 0) return 0;

  let total = 0;
  let [curStart, curEnd] = valid[0];
  for (let i = 1; i < valid.length; i += 1) {
    const [nextStart, nextEnd] = valid[i];
    if (nextStart <= curEnd + 1) {
      if (nextEnd > curEnd) curEnd = nextEnd;
    } else {
      total += curEnd - curStart + 1;
      curStart = nextStart;
      curEnd = nextEnd;
    }
  }
  total += curEnd - curStart + 1;
  return total;
}

export function computeEpisodeLifetime(
  item: Pick<
    MediaItem,
    | "kind"
    | "runtimeMinutes"
    | "baselineEpisodes"
    | "baselineSeason"
    | "baselineEpisode"
    | "metadata"
  >,
  logs: Array<Pick<ConsumptionLog, "season" | "epStart" | "epEnd">>,
): EpisodeLifetimeReference | null {
  if (item.kind !== "anime" && item.kind !== "tv") return null;
  if (item.baselineEpisodes == null && item.baselineSeason == null) return null;

  if (item.kind === "anime") {
    const baselineEpisodes = item.baselineEpisodes ?? 0;
    const intervals: Array<[number, number]> = [];
    if (baselineEpisodes > 0) {
      intervals.push([1, baselineEpisodes]);
    }
    for (const log of logs) {
      if (log.epStart != null) {
        intervals.push([log.epStart, log.epEnd ?? log.epStart]);
      }
    }
    const totalEpisodes = mergeIntervalCount(intervals);
    const perEp =
      item.runtimeMinutes != null && item.runtimeMinutes > 0
        ? item.runtimeMinutes
        : DEFAULT_ANIME_EPISODE_MINUTES;

    return {
      baselineEpisodes: item.baselineEpisodes,
      baselineSeason: null,
      baselineEpisode: null,
      totalEpisodes,
      estimatedMinutes: totalEpisodes * perEp,
    };
  }

  // TV show
  const baselineSeason = item.baselineSeason ?? null;
  const baselineEpisode = item.baselineEpisode ?? null;
  let baselineEpisodes = item.baselineEpisodes ?? null;
  if (
    baselineEpisodes == null &&
    baselineSeason != null &&
    baselineEpisode != null
  ) {
    const prior = countPriorSeasonEpisodes(item.metadata, baselineSeason);
    if (prior != null) {
      baselineEpisodes = prior + baselineEpisode;
    }
  }

  let totalEpisodes: number | null = null;
  if (baselineSeason != null && baselineEpisode != null) {
    if (baselineEpisodes != null) {
      const sameSeasonIntervals: Array<[number, number]> = [];
      if (baselineEpisode > 0) {
        sameSeasonIntervals.push([1, baselineEpisode]);
      }
      const laterBySeason = new Map<number, Array<[number, number]>>();

      for (const log of logs) {
        if (log.epStart == null) continue;
        const season = log.season ?? 1;
        const range: [number, number] = [log.epStart, log.epEnd ?? log.epStart];
        if (season >= 1 && season < baselineSeason) {
          // Already covered by baseline
          continue;
        }
        if (season === baselineSeason) {
          sameSeasonIntervals.push(range);
        } else {
          let list = laterBySeason.get(season);
          if (!list) {
            list = [];
            laterBySeason.set(season, list);
          }
          list.push(range);
        }
      }

      const extraInBaselineSeason =
        mergeIntervalCount(sameSeasonIntervals) - baselineEpisode;
      let laterEpisodes = 0;
      for (const list of laterBySeason.values()) {
        laterEpisodes += mergeIntervalCount(list);
      }
      totalEpisodes =
        baselineEpisodes + Math.max(0, extraInBaselineSeason) + laterEpisodes;
    }
  } else if (baselineEpisodes != null) {
    const bySeason = new Map<number, Array<[number, number]>>();
    for (const log of logs) {
      if (log.epStart == null) continue;
      const season = log.season ?? 1;
      let list = bySeason.get(season);
      if (!list) {
        list = [];
        bySeason.set(season, list);
      }
      list.push([log.epStart, log.epEnd ?? log.epStart]);
    }
    let loggedUnique = 0;
    for (const list of bySeason.values()) {
      loggedUnique += mergeIntervalCount(list);
    }
    totalEpisodes = baselineEpisodes + loggedUnique;
  }

  const perEp =
    item.runtimeMinutes != null && item.runtimeMinutes > 0
      ? item.runtimeMinutes
      : DEFAULT_TV_EPISODE_MINUTES;

  return {
    baselineEpisodes,
    baselineSeason,
    baselineEpisode,
    totalEpisodes,
    estimatedMinutes: totalEpisodes != null ? totalEpisodes * perEp : null,
  };
}
