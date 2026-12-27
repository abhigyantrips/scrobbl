import type {
  ConsumptionLog,
  ConsumptionLogWithItem,
  MediaItem,
  MediaKind,
} from "../../shared/types";
import { formatDuration } from "./format";

export type DiaryItemGroup = {
  itemId: string;
  item: MediaItem;
  kind: MediaKind;
  entries: ConsumptionLogWithItem[];
};

export type DiaryGroupSummary = {
  /** Compact context badge placed beside the title (e.g. "5 eps", "3 sessions", "Ep 14"). */
  titleBadge: string | null;
  /** Top-level cumulation placed on the right edge of the heading (e.g. "6h 30m", "2h", "38%"). */
  cumulation: string;
};

export type DiarySubEntryText = {
  /** Primary entry metric on the left of a sub-row (e.g. "3h", "Ep 1028–1030", "p. 166–210"). */
  primary: string;
  /** Optional muted secondary metric inline after primary (e.g. "1h 12m", "45p · 42%"). */
  secondary: string | null;
};

function compareSameDayGroupEntries(
  kind: MediaKind,
  a: ConsumptionLogWithItem,
  b: ConsumptionLogWithItem,
): number {
  if (kind === "anime" || kind === "tv") {
    if (a.epStart != null && b.epStart != null) {
      if (kind === "tv") {
        const seasonDiff = (b.season ?? 1) - (a.season ?? 1);
        if (seasonDiff !== 0) return seasonDiff;
      }
      const aEnd = a.epEnd != null && a.epEnd >= a.epStart ? a.epEnd : a.epStart;
      const bEnd = b.epEnd != null && b.epEnd >= b.epStart ? b.epEnd : b.epStart;
      if (bEnd !== aEnd) return bEnd - aEnd;
      if (b.epStart !== a.epStart) return b.epStart - a.epStart;
    }
  } else if (kind === "book") {
    const aEnd = a.pageEnd ?? a.pageStart;
    const bEnd = b.pageEnd ?? b.pageStart;
    if (aEnd != null && bEnd != null && bEnd !== aEnd) {
      return bEnd - aEnd;
    }
    if (a.pageStart != null && b.pageStart != null && b.pageStart !== a.pageStart) {
      return b.pageStart - a.pageStart;
    }
  }
  return 0;
}

export function groupDayEntriesByItem(
  entries: readonly ConsumptionLogWithItem[],
): DiaryItemGroup[] {
  const map = new Map<string, DiaryItemGroup>();
  for (const entry of entries) {
    let group = map.get(entry.itemId);
    if (!group) {
      group = {
        itemId: entry.itemId,
        item: entry.item,
        kind: entry.kind,
        entries: [],
      };
      map.set(entry.itemId, group);
    }
    group.entries.push(entry);
  }
  const groups = Array.from(map.values());
  for (const group of groups) {
    if (group.entries.length > 1) {
      group.entries.sort((a, b) =>
        compareSameDayGroupEntries(group.kind, a, b),
      );
    }
  }
  return groups;
}

export function getEntryEpisodeCount(
  entry: Pick<ConsumptionLog, "epStart" | "epEnd">,
): number {
  if (entry.epStart == null) return 0;
  const end =
    entry.epEnd != null && entry.epEnd >= entry.epStart
      ? entry.epEnd
      : entry.epStart;
  return end - entry.epStart + 1;
}

export function formatEntryEpisodeLabel(
  entry: Pick<ConsumptionLog, "kind" | "season" | "epStart" | "epEnd">,
): string {
  const start = entry.epStart ?? 1;
  const end = entry.epEnd != null && entry.epEnd >= start ? entry.epEnd : start;

  if (entry.kind === "tv") {
    const season = `S${String(entry.season ?? 1).padStart(2, "0")}`;
    const epStr =
      end > start
        ? `E${String(start).padStart(2, "0")}–E${String(end).padStart(2, "0")}`
        : `E${String(start).padStart(2, "0")}`;
    return `${season} ${epStr}`;
  }

  return end > start ? `Ep ${start}–${end}` : `Ep ${start}`;
}

function getEntryPagesRead(
  entry: Pick<ConsumptionLog, "pageStart" | "pageEnd" | "pagesRead">,
): number {
  if (entry.pagesRead != null && entry.pagesRead > 0) return entry.pagesRead;
  if (
    entry.pageStart != null &&
    entry.pageEnd != null &&
    entry.pageEnd >= entry.pageStart
  ) {
    return entry.pageEnd - entry.pageStart + 1;
  }
  return 0;
}

export function summarizeDiaryItemGroup(
  group: DiaryItemGroup,
): DiaryGroupSummary {
  const { entries, kind } = group;
  const isMulti = entries.length > 1;

  let totalMinutes = 0;
  let totalEpisodes = 0;
  let totalPages = 0;
  let latestProgress: number | null = null;

  for (const entry of entries) {
    if (entry.durationMinutes != null && entry.durationMinutes > 0) {
      totalMinutes += entry.durationMinutes;
    }
    totalEpisodes += getEntryEpisodeCount(entry);
    totalPages += getEntryPagesRead(entry);
    if (latestProgress == null && entry.progressPercent != null) {
      latestProgress = entry.progressPercent;
    }
  }

  const hasDuration = totalMinutes > 0;
  const sessionBadge = `${entries.length} Sessions`;

  switch (kind) {
    case "game":
      return {
        titleBadge: isMulti ? sessionBadge : null,
        cumulation: hasDuration ? formatDuration(totalMinutes) : "Played",
      };

    case "anime":
    case "tv": {
      if (!isMulti) {
        const entry = entries[0];
        const epLabel = formatEntryEpisodeLabel(entry);
        const epCount = getEntryEpisodeCount(entry);
        if (hasDuration) {
          return {
            titleBadge:
              epCount > 1 ? `${epLabel} · ${epCount} Episodes` : epLabel,
            cumulation: formatDuration(totalMinutes),
          };
        }
        return {
          titleBadge: epCount > 1 ? `${epCount} Episodes` : null,
          cumulation: epLabel,
        };
      }

      const epBadge =
        totalEpisodes > 0
          ? `${totalEpisodes} ${totalEpisodes === 1 ? "Episode" : "Episodes"}`
          : `${entries.length} Logs`;

      return {
        titleBadge: epBadge,
        cumulation: hasDuration ? formatDuration(totalMinutes) : "",
      };
    }

    case "movie": {
      if (!isMulti) {
        const pct = entries[0].progressPercent;
        if (hasDuration) {
          return {
            titleBadge: pct != null && pct < 100 ? `${pct}%` : null,
            cumulation: formatDuration(totalMinutes),
          };
        }
        return {
          titleBadge: null,
          cumulation: pct != null ? `${pct}%` : "Watched",
        };
      }

      if (hasDuration) {
        const durationStr = formatDuration(totalMinutes);
        return {
          titleBadge: sessionBadge,
          cumulation:
            latestProgress != null && latestProgress < 100
              ? `${durationStr} · ${latestProgress}%`
              : durationStr,
        };
      }

      return {
        titleBadge: sessionBadge,
        cumulation: latestProgress != null ? `${latestProgress}%` : "Watched",
      };
    }

    case "book": {
      if (!isMulti) {
        const entry = entries[0];
        const hasRange = entry.pageStart != null && entry.pageEnd != null;
        const rangeLabel = hasRange
          ? `p. ${entry.pageStart}–${entry.pageEnd}`
          : null;
        const parts: string[] = [];
        const pages = getEntryPagesRead(entry);
        if (pages > 0) parts.push(`${pages}p`);
        if (entry.progressPercent != null) parts.push(`${entry.progressPercent}%`);
        if (parts.length === 0 && hasDuration) {
          parts.push(formatDuration(totalMinutes));
        }

        if (rangeLabel && parts.length > 0) {
          return {
            titleBadge: rangeLabel,
            cumulation: parts.join(" · "),
          };
        }

        return {
          titleBadge: null,
          cumulation: parts.join(" · ") || rangeLabel || "Read",
        };
      }

      const parts: string[] = [];
      if (totalPages > 0) parts.push(`${totalPages}p`);
      if (latestProgress != null) parts.push(`${latestProgress}%`);
      if (parts.length === 0 && hasDuration) {
        parts.push(formatDuration(totalMinutes));
      }

      return {
        titleBadge: sessionBadge,
        cumulation: parts.join(" · ") || "Read",
      };
    }
  }
}

export function formatDiarySubEntry(
  entry: Pick<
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
): DiarySubEntryText {
  switch (entry.kind) {
    case "game":
      return {
        primary:
          entry.durationMinutes != null && entry.durationMinutes > 0
            ? formatDuration(entry.durationMinutes)
            : "Played",
        secondary: null,
      };

    case "anime":
    case "tv":
      return {
        primary: formatEntryEpisodeLabel(entry),
        secondary:
          entry.durationMinutes != null && entry.durationMinutes > 0
            ? formatDuration(entry.durationMinutes)
            : null,
      };

    case "movie": {
      const hasDuration =
        entry.durationMinutes != null && entry.durationMinutes > 0;
      if (entry.progressPercent != null && hasDuration) {
        return {
          primary: `${entry.progressPercent}%`,
          secondary: formatDuration(entry.durationMinutes!),
        };
      }
      return {
        primary: hasDuration
          ? formatDuration(entry.durationMinutes!)
          : entry.progressPercent != null
            ? `${entry.progressPercent}%`
            : "Watched",
        secondary: null,
      };
    }

    case "book": {
      const hasDuration =
        entry.durationMinutes != null && entry.durationMinutes > 0;
      const pages = getEntryPagesRead(entry);

      if (entry.pageStart != null && entry.pageEnd != null) {
        const sec: string[] = [];
        if (pages > 0) sec.push(`${pages}p`);
        if (entry.progressPercent != null) sec.push(`${entry.progressPercent}%`);
        if (sec.length === 0 && hasDuration) {
          sec.push(formatDuration(entry.durationMinutes!));
        }
        return {
          primary: `p. ${entry.pageStart}–${entry.pageEnd}`,
          secondary: sec.length > 0 ? sec.join(" · ") : null,
        };
      }

      if (pages > 0) {
        return {
          primary: `${pages}p`,
          secondary:
            entry.progressPercent != null ? `${entry.progressPercent}%` : null,
        };
      }

      if (entry.progressPercent != null) {
        return {
          primary: `${entry.progressPercent}%`,
          secondary: hasDuration ? formatDuration(entry.durationMinutes!) : null,
        };
      }

      return {
        primary: hasDuration ? formatDuration(entry.durationMinutes!) : "Read",
        secondary: null,
      };
    }
  }
}
