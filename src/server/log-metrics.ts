import type { MediaItem, MediaKind } from "../shared/types.js";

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
      return {
        ...empty,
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
      return {
        ...empty,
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
