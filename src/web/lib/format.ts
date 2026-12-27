import type {
  ConsumptionLog,
  LogSource,
  MediaKind,
  TimeRange,
} from "../../shared/types";

export const TIME_RANGE_LABELS: Record<TimeRange, string> = {
  "7d": "7D",
  "30d": "30D",
  "90d": "90D",
  "1y": "1Y",
  all: "ALL",
};

export const TIME_RANGE_DESCRIPTIONS: Record<TimeRange, string> = {
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  "90d": "Last 90 days",
  "1y": "Last 12 months",
  all: "All time",
};

export const MEDIA_KIND_LABELS: Record<MediaKind, string> = {
  movie: "Movies",
  tv: "TV",
  anime: "Anime",
  game: "Games",
  book: "Books",
};

export const MEDIA_KIND_SINGULAR: Record<MediaKind, string> = {
  movie: "Movie",
  tv: "TV Show",
  anime: "Anime",
  game: "Game",
  book: "Book",
};

export const MEDIA_KIND_PROSE_PLURAL: Record<MediaKind, string> = {
  movie: "movies",
  tv: "TV shows",
  anime: "anime",
  game: "games",
  book: "books",
};

export const MEDIA_KIND_PROSE_SINGULAR: Record<MediaKind, string> = {
  movie: "movie",
  tv: "TV show",
  anime: "anime",
  game: "game",
  book: "book",
};

export const MEDIA_KIND_COLORS: Record<
  MediaKind | "music",
  { badge: string; chart: string; dot: string }
> = {
  movie: {
    badge:
      "bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/20",
    chart: "#e11d48",
    dot: "bg-rose-500",
  },
  tv: {
    badge: "bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/20",
    chart: "#0284c7",
    dot: "bg-sky-500",
  },
  anime: {
    badge:
      "bg-violet-500/10 text-violet-700 dark:text-violet-300 border-violet-500/20",
    chart: "#7c3aed",
    dot: "bg-violet-500",
  },
  game: {
    badge:
      "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20",
    chart: "#059669",
    dot: "bg-emerald-500",
  },
  book: {
    badge:
      "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/20",
    chart: "#d97706",
    dot: "bg-amber-500",
  },
  music: {
    badge:
      "bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/20",
    chart: "#4f46e5",
    dot: "bg-indigo-500",
  },
};

export function formatDuration(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  const hrLabel = hours === 1 ? "Hr" : "Hrs";
  const minLabel = mins === 1 ? "Min" : "Mins";
  if (hours > 0 && mins > 0) return `${hours} ${hrLabel} ${mins} ${minLabel}`;
  if (hours > 0) return `${hours} ${hrLabel}`;
  return `${mins} ${minLabel}`;
}

export function formatHoursCompact(minutes: number): string {
  if (minutes <= 0) return "0 Hrs";
  if (minutes < 60) {
    const mins = Math.round(minutes);
    return `${mins} ${mins === 1 ? "Min" : "Mins"}`;
  }
  const hours = minutes / 60;
  const val = hours >= 10 ? Math.round(hours) : Number(hours.toFixed(1));
  return `${val} ${val === 1 ? "Hr" : "Hrs"}`;
}

export function formatChartMinutes(minutes: number): string {
  if (minutes <= 0) return "0";
  if (minutes < 60) {
    const mins = Math.round(minutes);
    return `${mins} ${mins === 1 ? "Min" : "Mins"}`;
  }
  const hours = minutes / 60;
  const val = Number.isInteger(hours) ? hours : Number(hours.toFixed(1));
  return `${val} ${val === 1 ? "Hr" : "Hrs"}`;
}

export function formatLogUnit(
  log: Pick<
    ConsumptionLog,
    | "kind"
    | "durationMinutes"
    | "progressPercent"
    | "season"
    | "epStart"
    | "epEnd"
    | "pageStart"
    | "pageEnd"
    | "pagesRead"
  >,
): string {
  switch (log.kind) {
    case "movie": {
      const parts: string[] = [];
      if (log.progressPercent != null) parts.push(`${log.progressPercent}%`);
      if (log.durationMinutes != null)
        parts.push(formatDuration(log.durationMinutes));
      return parts.join(" · ") || "Watched";
    }
    case "tv": {
      const season = `S${String(log.season ?? 1).padStart(2, "0")}`;
      const start = log.epStart ?? 1;
      const end = log.epEnd ?? start;
      const count = end - start + 1;
      const epStr =
        end > start
          ? `E${String(start).padStart(2, "0")}–E${String(end).padStart(2, "0")}`
          : `E${String(start).padStart(2, "0")}`;
      return count > 1
        ? `${season} ${epStr} (${count} Episodes)`
        : `${season} ${epStr}`;
    }
    case "anime": {
      const start = log.epStart ?? 1;
      const end = log.epEnd ?? start;
      const count = end - start + 1;
      const epStr = end > start ? `Ep ${start}–${end}` : `Ep ${start}`;
      return count > 1 ? `${epStr} (${count} Episodes)` : epStr;
    }
    case "game":
      return log.durationMinutes != null
        ? formatDuration(log.durationMinutes)
        : "Played";
    case "book": {
      const parts: string[] = [];
      if (log.pageStart != null && log.pageEnd != null) {
        parts.push(`p. ${log.pageStart}–${log.pageEnd}`);
      }
      if (log.pagesRead != null) {
        parts.push(`${log.pagesRead}p`);
      }
      if (log.progressPercent != null) {
        parts.push(`${log.progressPercent}%`);
      }
      return parts.join(" · ") || "Read";
    }
  }
}

export function formatSourceLabel(source: LogSource): string | null {
  switch (source) {
    case "steam":
      return "Steam";
    case "epic":
      return "Epic";
    case "webhook":
      return "Webhook";
    case "manual":
      return null;
  }
}

export function formatDiaryDayHeading(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!y || !m || !d) return dateStr;
  const date = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

export function formatLedgerDayHeading(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!y || !m || !d) return dateStr;
  const date = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const currentYear = new Date().getFullYear();
  return new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(y !== currentYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
  }).format(date);
}

export function formatShortDate(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!y || !m || !d) return dateStr;
  const date = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return new Intl.DateTimeFormat(undefined, {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(date);
}

export function formatShortDateWithWeekday(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!y || !m || !d) return dateStr;
  const date = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const dayMonth = new Intl.DateTimeFormat(undefined, {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(date);
  const weekday = new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    timeZone: "UTC",
  }).format(date);
  return `${dayMonth} (${weekday})`;
}

export function formatClockTime(timestampMs: number): string {
  return new Intl.DateTimeFormat(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(timestampMs));
}

/**
 * Date-only backdated logs are stored at local 23:59:59.999 (or legacy
 * 12:00:00.000) rather than an exact logged timestamp.
 */
export function isDateOnlyTimestamp(timestampMs: number): boolean {
  const dt = new Date(timestampMs);
  const isEndOfDay =
    dt.getHours() === 23 &&
    dt.getMinutes() === 59 &&
    dt.getSeconds() === 59 &&
    dt.getMilliseconds() === 999;
  const isLegacyNoon =
    dt.getHours() === 12 &&
    dt.getMinutes() === 0 &&
    dt.getSeconds() === 0 &&
    dt.getMilliseconds() === 0;
  return isEndOfDay || isLegacyNoon;
}

export function formatRelativeTime(timestampMs: number | null): string {
  if (!timestampMs) return "Never";
  const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
  if (diffSec < 60) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 30) return `${diffDays}d ago`;
  return new Intl.DateTimeFormat(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(timestampMs));
}

export function getLocalDateString(offsetDays = 0): string {
  const dt = new Date(Date.now() + offsetDays * 86_400_000);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, "0");
  const d = String(dt.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
