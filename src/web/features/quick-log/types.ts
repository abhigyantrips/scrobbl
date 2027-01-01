import type {
  MediaItem,
  MediaKind,
  SearchResultItem,
} from "../../../shared/types";

export type SelectedTarget =
  | {
      mode: "existing";
      itemId: string;
      kind: MediaKind;
      title: string;
      subtitle: string | null;
      year: number | null;
      posterUrl: string | null;
      runtimeMinutes: number | null;
      pageCount: number | null;
      baselineEpisodes: number | null;
      baselineSeason: number | null;
      baselineEpisode: number | null;
      metadata: Record<string, unknown> | null;
    }
  | {
      mode: "provider";
      candidate: SearchResultItem;
    }
  | {
      mode: "manual";
      kind: MediaKind;
      title: string;
      year: string;
      runtimeMinutes: string;
      pageCount: string;
      posterUrl: string;
    };

export type ManualSelectedTarget = Extract<SelectedTarget, { mode: "manual" }>;

export type BaselinePrompt = {
  label: string;
  needsManualCount: boolean;
};

export type RecentPick = {
  item: MediaItem;
  lastUnit: string;
  lastDate: string;
};

export const DEFAULT_TAG_SUGGESTIONS = [
  "first-time",
  "rewatch",
  "endless",
  "finished",
  "co-op",
];

export const GAME_QUICK_CHIPS = [
  { label: "30 Mins", minutes: 30 },
  { label: "1 Hr", minutes: 60 },
  { label: "2 Hrs", minutes: 120 },
  { label: "3 Hrs", minutes: 180 },
];

export const EPISODE_QUICK_CHIPS = [
  { label: "1 Episode", mode: "single" as const },
  { label: "+1 Episode", mode: "add" as const, delta: 1 },
  { label: "+2 Episodes", mode: "add" as const, delta: 2 },
  { label: "+3 Episodes", mode: "add" as const, delta: 3 },
];

export type EpisodeQuickChip = (typeof EPISODE_QUICK_CHIPS)[number];

export const BOOK_PAGE_QUICK_CHIPS = [10, 25, 50] as const;

export const RATING_PILLS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

export function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function getKnownPriorSeasonEpisodes(
  metadata: Record<string, unknown> | null | undefined,
  beforeSeason: number,
): number | null {
  if (beforeSeason <= 1) return 0;
  const rawSeasons = metadata?.seasons;
  if (!Array.isArray(rawSeasons)) return null;
  const map = new Map<number, number>();
  for (const entry of rawSeasons) {
    if (!entry || typeof entry !== "object") continue;
    const rec = entry as Record<string, unknown>;
    if (
      typeof rec.seasonNumber === "number" &&
      Number.isInteger(rec.seasonNumber) &&
      rec.seasonNumber >= 1 &&
      typeof rec.episodeCount === "number" &&
      Number.isInteger(rec.episodeCount) &&
      rec.episodeCount > 0
    ) {
      map.set(rec.seasonNumber, rec.episodeCount);
    }
  }
  let total = 0;
  for (let s = 1; s < beforeSeason; s += 1) {
    const count = map.get(s);
    if (count == null) return null;
    total += count;
  }
  return total;
}

export function mediaItemToTarget(item: MediaItem): SelectedTarget {
  return {
    mode: "existing",
    itemId: item.id,
    kind: item.kind,
    title: item.title,
    subtitle: item.subtitle,
    year: item.year,
    posterUrl: item.posterUrl,
    runtimeMinutes: item.runtimeMinutes,
    pageCount: item.pageCount,
    baselineEpisodes: item.baselineEpisodes,
    baselineSeason: item.baselineSeason,
    baselineEpisode: item.baselineEpisode,
    metadata: item.metadata,
  };
}
