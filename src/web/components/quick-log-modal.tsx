import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Add01Icon,
  Cancel01Icon,
  Remove01Icon,
  Search01Icon,
} from "@hugeicons/core-free-icons";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  MEDIA_KINDS,
  type MediaItem,
  type MediaKind,
  type SearchResultItem,
} from "../../shared/types";
import {
  createLog,
  fetchDiary,
  fetchItemSuggestion,
  searchMedia,
  updateLog,
  type CreateLogPayload,
} from "@/lib/api";
import { groupDayEntriesByItem } from "@/lib/diary-grouping";
import {
  formatDuration,
  formatLogUnit,
  formatShortDate,
  getLocalDateString,
  MEDIA_KIND_PROSE_PLURAL,
  MEDIA_KIND_SINGULAR,
} from "@/lib/format";
import { invalidateMediaQueries } from "@/lib/queries";
import { useQuickLog } from "@/lib/quick-log-context";
import { cn } from "@/lib/utils";
import { DatePicker } from "./date-picker";
import { KindIcon, MediaPoster } from "./media-poster";
import { SelectField } from "./select-field";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import { Dialog, DialogContent, DialogFooter } from "./ui/dialog";
import { Input, Textarea } from "./ui/input";
import { Tabs, TabsList, TabsTrigger } from "./ui/tabs";

type SelectedTarget =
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

const DEFAULT_TAG_SUGGESTIONS = [
  "first-time",
  "rewatch",
  "endless",
  "finished",
  "co-op",
];

const GAME_QUICK_CHIPS = [
  { label: "30 Mins", minutes: 30 },
  { label: "1 Hr", minutes: 60 },
  { label: "2 Hrs", minutes: 120 },
  { label: "3 Hrs", minutes: 180 },
];

const EPISODE_QUICK_CHIPS = [
  { label: "1 Episode", mode: "single" as const },
  { label: "+1 Episode", mode: "add" as const, delta: 1 },
  { label: "+2 Episodes", mode: "add" as const, delta: 2 },
  { label: "+3 Episodes", mode: "add" as const, delta: 3 },
];

const BOOK_PAGE_QUICK_CHIPS = [10, 25, 50] as const;

const RATING_PILLS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

function NumberStepper({
  value,
  onChange,
  min = 0,
  max,
  placeholder,
  ariaLabel,
}: {
  value: string;
  onChange: (next: string) => void;
  min?: number;
  max?: number;
  placeholder?: string;
  ariaLabel: string;
}) {
  const parsed = Number.parseInt(value, 10);
  const hasNumeric = Number.isFinite(parsed);
  const canDecrement = hasNumeric && parsed > min;
  const canIncrement = max == null || !hasNumeric || parsed < max;

  const step = (delta: number) => {
    const nextVal = hasNumeric
      ? parsed + delta
      : delta > 0
        ? Math.max(min, 1)
        : min;
    const clamped =
      max != null
        ? Math.min(max, Math.max(min, nextVal))
        : Math.max(min, nextVal);
    onChange(String(clamped));
  };

  return (
    <div className="flex items-center gap-1.5">
      <Button
        variant="outline"
        size="icon"
        onClick={() => step(-1)}
        disabled={!canDecrement}
        aria-label={`Decrease ${ariaLabel}`}
        className="stepper-button"
      >
        <HugeiconsIcon icon={Remove01Icon} size={15} />
      </Button>
      <Input
        type="number"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        className="stepper-input min-w-0 flex-1 text-center tabular-nums"
      />
      <Button
        variant="outline"
        size="icon"
        onClick={() => step(1)}
        disabled={!canIncrement}
        aria-label={`Increase ${ariaLabel}`}
        className="stepper-button"
      >
        <HugeiconsIcon icon={Add01Icon} size={15} />
      </Button>
    </div>
  );
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function getKnownPriorSeasonEpisodes(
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

function mediaItemToTarget(item: MediaItem): SelectedTarget {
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

export function QuickLogModal() {
  const { isOpen, options, closeQuickLog } = useQuickLog();
  const queryClient = useQueryClient();

  const editLog = options.editLog ?? null;
  const isEditing = Boolean(editLog);

  const [kind, setKind] = useState<MediaKind>("movie");
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [selected, setSelected] = useState<SelectedTarget | null>(null);

  // Movie state
  const [movieMode, setMovieMode] = useState<"full" | "partial">("full");
  const [movieHours, setMovieHours] = useState("");
  const [movieMins, setMovieMins] = useState("");
  const [moviePercent, setMoviePercent] = useState("");

  // TV / Anime state
  const [season, setSeason] = useState("1");
  const [epStart, setEpStart] = useState("1");
  const [epEnd, setEpEnd] = useState("1");
  const [baselineBeforeStart, setBaselineBeforeStart] = useState(false);
  const [manualBaselineEpisodes, setManualBaselineEpisodes] = useState("");

  // Game state
  const [gameHours, setGameHours] = useState("1");
  const [gameMins, setGameMins] = useState("0");

  // Book state
  const [bookMode, setBookMode] = useState<"range" | "pages" | "percent">(
    "range",
  );
  const [pageStart, setPageStart] = useState("1");
  const [pageEnd, setPageEnd] = useState("");
  const [pagesRead, setPagesRead] = useState("");
  const [bookPercent, setBookPercent] = useState("");

  // Date & optional context
  const [loggedDate, setLoggedDate] = useState(() => getLocalDateString(0));
  const [showExtras, setShowExtras] = useState(false);
  const [rating, setRating] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState("");
  const [note, setNote] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  // Reset form whenever modal opens
  useEffect(() => {
    if (!isOpen) return;
    setFormError(null);
    setSearchQuery("");
    setDebouncedQuery("");
    setTagInput("");

    if (editLog) {
      setKind(editLog.kind);
      setSelected(mediaItemToTarget(editLog.item));
      setLoggedDate(editLog.loggedDate);
      setRating(editLog.rating != null ? String(editLog.rating) : "");
      setTags(editLog.tags);
      setNote(editLog.note ?? "");
      setShowExtras(
        Boolean(editLog.rating != null || editLog.tags.length || editLog.note),
      );

      if (editLog.kind === "movie") {
        if (editLog.progressPercent === 100) {
          setMovieMode("full");
        } else {
          setMovieMode("partial");
        }
        const total = editLog.durationMinutes ?? 0;
        setMovieHours(total >= 60 ? String(Math.floor(total / 60)) : "");
        setMovieMins(total > 0 ? String(total % 60) : "");
        setMoviePercent(
          editLog.progressPercent != null ? String(editLog.progressPercent) : "",
        );
      } else if (editLog.kind === "tv" || editLog.kind === "anime") {
        setSeason(editLog.season != null ? String(editLog.season) : "1");
        setEpStart(editLog.epStart != null ? String(editLog.epStart) : "1");
        setEpEnd(editLog.epEnd != null ? String(editLog.epEnd) : "1");
      } else if (editLog.kind === "game") {
        const total = editLog.durationMinutes ?? 60;
        setGameHours(String(Math.floor(total / 60)));
        setGameMins(String(total % 60));
      } else if (editLog.kind === "book") {
        if (editLog.pageStart != null && editLog.pageEnd != null) {
          setBookMode("range");
          setPageStart(String(editLog.pageStart));
          setPageEnd(String(editLog.pageEnd));
        } else if (editLog.pagesRead != null) {
          setBookMode("pages");
          setPagesRead(String(editLog.pagesRead));
        } else {
          setBookMode("percent");
          setBookPercent(
            editLog.progressPercent != null
              ? String(editLog.progressPercent)
              : "",
          );
        }
      }
      return;
    }

    const initialKind = options.presetItem?.kind ?? options.kind ?? "movie";
    setKind(initialKind);
    setSelected(
      options.presetItem ? mediaItemToTarget(options.presetItem) : null,
    );
    setLoggedDate(getLocalDateString(0));
    setShowExtras(false);
    setRating("");
    setTags([]);
    setNote("");
    setMovieMode("full");
    setMovieHours("");
    setMovieMins("");
    setMoviePercent("");
    setSeason("1");
    setEpStart("1");
    setEpEnd("1");
    setBaselineBeforeStart(false);
    setManualBaselineEpisodes("");
    setGameHours("1");
    setGameMins("0");
    setBookMode("range");
    setPageStart("1");
    setPageEnd("");
    setPagesRead("");
    setBookPercent("");
  }, [isOpen, editLog, options.kind, options.presetItem]);

  // Debounce search query
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setDebouncedQuery("");
      return;
    }
    const timer = setTimeout(() => setDebouncedQuery(trimmed), 220);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const searchEnabled = isOpen && !selected && debouncedQuery.length >= 1;
  const searchResultsQuery = useQuery({
    queryKey: ["search", kind, debouncedQuery],
    queryFn: () => searchMedia(kind, debouncedQuery),
    enabled: searchEnabled,
  });

  // Fetch existing tags from diary for autocomplete chips
  const tagsQuery = useQuery({
    queryKey: ["diary", "tags-hint"],
    queryFn: () => fetchDiary({ limit: 1 }),
    enabled: isOpen,
    staleTime: 60_000,
  });

  // Fetch recent diary entries for quick picks by active media kind
  const recentPicksQuery = useQuery({
    queryKey: ["diary", "recent-picks", kind],
    queryFn: () => fetchDiary({ kind, limit: 20 }),
    enabled: isOpen && !isEditing && !selected,
    staleTime: 30_000,
  });

  const recentPicks = useMemo(() => {
    const seen = new Set<string>();
    const picks: { item: MediaItem; lastUnit: string; lastDate: string }[] = [];
    for (const group of recentPicksQuery.data?.days ?? []) {
      for (const itemGroup of groupDayEntriesByItem(group.entries)) {
        const entry = itemGroup.entries[0];
        if (!entry || seen.has(entry.item.id)) continue;
        seen.add(entry.item.id);
        picks.push({
          item: entry.item,
          lastUnit: formatLogUnit(entry),
          lastDate: entry.loggedDate,
        });
        if (picks.length >= 4) return picks;
      }
    }
    return picks;
  }, [recentPicksQuery.data?.days]);

  const suggestedItemId =
    !isEditing && selected?.mode === "existing" ? selected.itemId : null;
  const suggestionQuery = useQuery({
    queryKey: ["item-suggest", suggestedItemId],
    queryFn: () => fetchItemSuggestion(suggestedItemId!),
    enabled: Boolean(suggestedItemId),
  });

  // Apply smart suggestions once loaded for a newly selected existing item
  useEffect(() => {
    if (isEditing || !suggestionQuery.data) return;
    const s = suggestionQuery.data.suggestion;
    if (suggestionQuery.data.kind === "tv") {
      if (s.season != null) setSeason(String(s.season));
      if (s.epStart != null) {
        setEpStart(String(s.epStart));
        setEpEnd(String(s.epEnd ?? s.epStart));
      }
    } else if (suggestionQuery.data.kind === "anime") {
      if (s.epStart != null) {
        setEpStart(String(s.epStart));
        setEpEnd(String(s.epEnd ?? s.epStart));
      }
    } else if (suggestionQuery.data.kind === "book") {
      if (s.pageStart != null) {
        setPageStart(String(s.pageStart));
        setPageEnd("");
      }
    } else if (suggestionQuery.data.kind === "game") {
      if (s.durationMinutes != null) {
        setGameHours(String(Math.floor(s.durationMinutes / 60)));
        setGameMins(String(s.durationMinutes % 60));
      }
    }
  }, [isEditing, suggestionQuery.data]);

  const saveMutation = useMutation({
    mutationFn: async (payload: CreateLogPayload) => {
      if (editLog) {
        const { itemId: _i, item: _it, ...patch } = payload;
        return updateLog(editLog.id, patch);
      }
      return createLog(payload);
    },
    onSuccess: async (saved) => {
      await invalidateMediaQueries(queryClient, saved.itemId);
      closeQuickLog();
    },
    onError: (err) => {
      setFormError(err instanceof Error ? err.message : "Failed to save log");
    },
  });

  const runtimeMinutes = useMemo(() => {
    if (!selected) return null;
    if (selected.mode === "existing") return selected.runtimeMinutes;
    if (selected.mode === "provider") return selected.candidate.runtimeMinutes;
    const parsed = Number.parseInt(selected.runtimeMinutes, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }, [selected]);

  const pageCount = useMemo(() => {
    if (!selected) return null;
    if (selected.mode === "existing") return selected.pageCount;
    if (selected.mode === "provider") return selected.candidate.pageCount;
    const parsed = Number.parseInt(selected.pageCount, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }, [selected]);

  const moviePreviewPercent = useMemo(() => {
    const h = Number.parseInt(movieHours || "0", 10) || 0;
    const m = Number.parseInt(movieMins || "0", 10) || 0;
    const total = h * 60 + m;
    if (total <= 0 || !runtimeMinutes) return null;
    return Math.min(100, Math.round((total / runtimeMinutes) * 1000) / 10);
  }, [movieHours, movieMins, runtimeMinutes]);

  const bookRangePreview = useMemo(() => {
    const start = Number.parseInt(pageStart, 10);
    const end = Number.parseInt(pageEnd, 10);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) {
      return null;
    }
    const read = end - start + 1;
    const pct =
      pageCount && pageCount > 0
        ? Math.min(100, Math.round((end / pageCount) * 1000) / 10)
        : null;
    return { read, pct };
  }, [pageStart, pageEnd, pageCount]);

  const baselinePrompt = useMemo(() => {
    if (isEditing || !selected) return null;
    const activeKind =
      selected.mode === "provider" ? selected.candidate.kind : selected.kind;
    if (activeKind !== "anime" && activeKind !== "tv") return null;

    const start = Number.parseInt(epStart, 10);
    if (!Number.isFinite(start) || start < 1) return null;

    const existingBaselineEpisodes =
      suggestionQuery.data?.baselineEpisodes ??
      (selected.mode === "existing" ? selected.baselineEpisodes : null);
    const existingBaselineSeason =
      suggestionQuery.data?.baselineSeason ??
      (selected.mode === "existing" ? selected.baselineSeason : null);

    if (activeKind === "anime") {
      if (start <= 1) return null;
      const suggestedNext = suggestionQuery.data?.suggestion.epStart ?? null;
      const hasBaseline = existingBaselineEpisodes != null;
      const jumpedAhead = suggestedNext != null && start > suggestedNext;
      if (hasBaseline && !jumpedAhead) return null;

      const priorEnd = start - 1;
      return {
        label:
          priorEnd === 1
            ? "I've already watched episode 1 before"
            : `I've already watched episodes 1–${priorEnd.toLocaleString()} before`,
        needsManualCount: false,
      };
    }

    // TV
    const s = Number.parseInt(season, 10);
    if (!Number.isFinite(s) || s < 1) return null;
    if (s === 1 && start <= 1) return null;

    const hasBaseline =
      existingBaselineSeason != null || existingBaselineEpisodes != null;
    const sugSeason = suggestionQuery.data?.suggestion.season ?? null;
    const sugEp = suggestionQuery.data?.suggestion.epStart ?? null;
    const jumpedAhead =
      sugSeason != null &&
      sugEp != null &&
      (s > sugSeason || (s === sugSeason && start > sugEp));
    if (hasBaseline && !jumpedAhead) return null;

    const metadata =
      selected.mode === "existing"
        ? selected.metadata
        : selected.mode === "provider"
          ? selected.candidate.metadata
          : null;
    const priorSeasonEps = getKnownPriorSeasonEpisodes(metadata, s);
    const knownTotal =
      priorSeasonEps != null ? priorSeasonEps + (start - 1) : null;

    const label =
      s === 1
        ? start === 2
          ? "I've already watched S01 E01 before"
          : `I've already watched S01 E01–E${pad2(start - 1)} before (${start - 1} Episodes)`
        : knownTotal != null
          ? `I've already watched everything before S${pad2(s)} E${pad2(start)} (${knownTotal.toLocaleString()} Episodes)`
          : `I've already watched everything before S${pad2(s)} E${pad2(start)}`;

    const willEnrichFromTmdb =
      selected.mode === "provider" && selected.candidate.provider === "tmdb";
    const needsManualCount =
      s > 1 && priorSeasonEps == null && !willEnrichFromTmdb;

    return {
      label,
      needsManualCount,
    };
  }, [isEditing, selected, epStart, season, suggestionQuery.data]);

  const tagSuggestions = useMemo(() => {
    const existing = tagsQuery.data?.availableTags ?? [];
    return Array.from(new Set([...existing, ...DEFAULT_TAG_SUGGESTIONS])).filter(
      (t) => !tags.includes(t),
    );
  }, [tagsQuery.data?.availableTags, tags]);

  const addTag = (raw: string) => {
    const cleaned = raw
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, "");
    if (!cleaned || tags.includes(cleaned) || tags.length >= 20) return;
    setTags([...tags, cleaned]);
    setTagInput("");
  };

  const handleKindChange = (nextKind: MediaKind) => {
    setKind(nextKind);
    setSelected(null);
    setSearchQuery("");
    setDebouncedQuery("");
    setBaselineBeforeStart(false);
    setManualBaselineEpisodes("");
  };

  const handleEpStartChange = (nextVal: string) => {
    setEpStart(nextVal);
    if (!epEnd || Number(epEnd) < Number(nextVal)) {
      setEpEnd(nextVal);
    }
  };

  const handleEpisodeQuickChip = (
    chip: (typeof EPISODE_QUICK_CHIPS)[number],
  ) => {
    const start = Math.max(1, Number.parseInt(epStart, 10) || 1);
    if (chip.mode === "single") {
      setEpStart(String(start));
      setEpEnd(String(start));
      return;
    }
    const currentEnd = Math.max(start, Number.parseInt(epEnd, 10) || start);
    setEpStart(String(start));
    setEpEnd(String(currentEnd + chip.delta));
  };

  const handleBookRangeQuickAdd = (delta: number) => {
    const start = Math.max(1, Number.parseInt(pageStart, 10) || 1);
    const parsedEnd = Number.parseInt(pageEnd, 10);
    const rawNext =
      Number.isFinite(parsedEnd) && parsedEnd >= start
        ? parsedEnd + delta
        : start + delta - 1;
    const clamped =
      pageCount && pageCount > 0 ? Math.min(pageCount, rawNext) : rawNext;
    setPageStart(String(start));
    setPageEnd(String(clamped));
  };

  const handleBookPagesQuickAdd = (delta: number) => {
    const current = Math.max(0, Number.parseInt(pagesRead, 10) || 0);
    const rawNext = current + delta;
    const clamped =
      pageCount && pageCount > 0 ? Math.min(pageCount, rawNext) : rawNext;
    setPagesRead(String(clamped));
  };

  const handleSelectRecentPick = (item: MediaItem) => {
    setBaselineBeforeStart(false);
    setManualBaselineEpisodes("");
    setSelected(mediaItemToTarget(item));
  };

  const handleSelectSearchResult = (item: SearchResultItem) => {
    setBaselineBeforeStart(false);
    setManualBaselineEpisodes("");
    if (item.source === "local" && item.itemId) {
      setSelected({
        mode: "existing",
        itemId: item.itemId,
        kind: item.kind,
        title: item.title,
        subtitle: item.subtitle,
        year: item.year,
        posterUrl: item.posterUrl,
        runtimeMinutes: item.runtimeMinutes,
        pageCount: item.pageCount,
        baselineEpisodes: item.baselineEpisodes ?? null,
        baselineSeason: item.baselineSeason ?? null,
        baselineEpisode: item.baselineEpisode ?? null,
        metadata: item.metadata,
      });
    } else {
      setSelected({ mode: "provider", candidate: item });
    }
  };

  const handleStartManual = () => {
    setBaselineBeforeStart(false);
    setManualBaselineEpisodes("");
    setSelected({
      mode: "manual",
      kind,
      title: searchQuery.trim(),
      year: "",
      runtimeMinutes: "",
      pageCount: "",
      posterUrl: "",
    });
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);

    if (!selected) {
      setFormError("Pick a title or create a manual entry first.");
      return;
    }

    const payload: CreateLogPayload = {
      loggedDate,
      tags,
      note: note.trim() ? note.trim() : null,
      rating: rating.trim() ? Number(rating) : null,
    };

    if (
      payload.rating != null &&
      (!Number.isFinite(payload.rating) ||
        payload.rating < 0.5 ||
        payload.rating > 10 ||
        Math.round(payload.rating * 2) !== payload.rating * 2)
    ) {
      setFormError("Rating must be between 0.5 and 10 in 0.5 steps.");
      return;
    }

    if (!isEditing) {
      if (selected.mode === "existing") {
        payload.itemId = selected.itemId;
      } else if (selected.mode === "provider") {
        const c = selected.candidate;
        payload.item = {
          kind: c.kind,
          provider: c.provider,
          externalId: c.externalId,
          title: c.title,
          subtitle: c.subtitle,
          year: c.year,
          posterUrl: c.posterUrl,
          runtimeMinutes: c.runtimeMinutes,
          pageCount: c.pageCount,
          episodeCount: c.episodeCount,
          metadata: c.metadata,
        };
      } else {
        if (!selected.title.trim()) {
          setFormError("Title is required.");
          return;
        }
        const yearNum = selected.year.trim()
          ? Number.parseInt(selected.year, 10)
          : null;
        const runtimeNum = selected.runtimeMinutes.trim()
          ? Number.parseInt(selected.runtimeMinutes, 10)
          : null;
        const pagesNum = selected.pageCount.trim()
          ? Number.parseInt(selected.pageCount, 10)
          : null;
        payload.item = {
          kind: selected.kind,
          provider: "manual",
          title: selected.title.trim(),
          year: Number.isFinite(yearNum) ? yearNum : null,
          runtimeMinutes: Number.isFinite(runtimeNum) ? runtimeNum : null,
          pageCount: Number.isFinite(pagesNum) ? pagesNum : null,
          posterUrl: selected.posterUrl.trim() || null,
        };
      }
    }

    const activeKind =
      selected.mode === "provider" ? selected.candidate.kind : selected.kind;

    if (activeKind === "movie") {
      if (movieMode === "full") {
        payload.completed = true;
      } else {
        const total =
          (Number.parseInt(movieHours || "0", 10) || 0) * 60 +
          (Number.parseInt(movieMins || "0", 10) || 0);
        const pct = moviePercent.trim() ? Number(moviePercent) : null;
        if (total > 0) payload.durationMinutes = total;
        if (pct != null && Number.isFinite(pct) && pct > 0) {
          payload.progressPercent = pct;
        }
        if (!payload.durationMinutes && !payload.progressPercent) {
          setFormError("Enter minutes watched or a percentage.");
          return;
        }
      }
    } else if (activeKind === "tv") {
      const s = Number.parseInt(season, 10);
      const start = Number.parseInt(epStart, 10);
      const end = epEnd.trim() ? Number.parseInt(epEnd, 10) : start;
      if (!Number.isFinite(start) || start < 1) {
        setFormError("Enter a valid starting episode.");
        return;
      }
      if (!Number.isFinite(end) || end < start) {
        setFormError("Ending episode must be >= starting episode.");
        return;
      }
      payload.season = Number.isFinite(s) && s >= 0 ? s : 1;
      payload.epStart = start;
      payload.epEnd = end;
      if (!isEditing && baselinePrompt && baselineBeforeStart) {
        payload.baselineBeforeStart = true;
        if (baselinePrompt.needsManualCount && manualBaselineEpisodes.trim()) {
          const manualCount = Number.parseInt(manualBaselineEpisodes, 10);
          if (Number.isFinite(manualCount) && manualCount >= 1) {
            payload.baselineEpisodes = manualCount;
          }
        }
      }
    } else if (activeKind === "anime") {
      const start = Number.parseInt(epStart, 10);
      const end = epEnd.trim() ? Number.parseInt(epEnd, 10) : start;
      if (!Number.isFinite(start) || start < 1) {
        setFormError("Enter a valid starting episode.");
        return;
      }
      if (!Number.isFinite(end) || end < start) {
        setFormError("Ending episode must be >= starting episode.");
        return;
      }
      payload.epStart = start;
      payload.epEnd = end;
      if (!isEditing && baselinePrompt && baselineBeforeStart) {
        payload.baselineBeforeStart = true;
      }
    } else if (activeKind === "game") {
      const total =
        (Number.parseInt(gameHours || "0", 10) || 0) * 60 +
        (Number.parseInt(gameMins || "0", 10) || 0);
      if (total < 1) {
        setFormError("Enter a session duration of at least 1 minute.");
        return;
      }
      payload.durationMinutes = total;
    } else if (activeKind === "book") {
      if (bookMode === "range") {
        const start = Number.parseInt(pageStart, 10);
        const end = Number.parseInt(pageEnd, 10);
        if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) {
          setFormError("Enter a valid page range (from <= to).");
          return;
        }
        payload.pageStart = start;
        payload.pageEnd = end;
      } else if (bookMode === "pages") {
        const read = Number.parseInt(pagesRead, 10);
        if (!Number.isFinite(read) || read < 1) {
          setFormError("Enter how many pages you read.");
          return;
        }
        payload.pagesRead = read;
      } else {
        const pct = Number(bookPercent);
        if (!Number.isFinite(pct) || pct <= 0 || pct > 100) {
          setFormError("Enter a progress percentage between 1 and 100.");
          return;
        }
        payload.progressPercent = pct;
      }
    }

    saveMutation.mutate(payload);
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && closeQuickLog()}>
      <DialogContent
        size="fullscreen-mobile"
        title={isEditing ? "Edit Diary Entry" : "Log Consumption"}
        description={
          isEditing
            ? "Update duration, episode range, date, or notes."
            : "Record what happened on the day it happened."
        }
      >
        <form onSubmit={handleSubmit} className="flex flex-1 flex-col gap-5">
          {/* Step 1: Category selector (select on mobile, pills on desktop) */}
          {!isEditing && !options.presetItem ? (
            <>
              <div className="md:hidden">
                <SelectField
                  label="Media type"
                  value={kind}
                  onValueChange={(next) => handleKindChange(next as MediaKind)}
                  options={MEDIA_KINDS.map((k) => ({
                    value: k,
                    label: MEDIA_KIND_SINGULAR[k],
                    icon: <KindIcon kind={k} size={15} />,
                  }))}
                />
              </div>
              <div className="hidden md:flex flex-wrap gap-2">
                {MEDIA_KINDS.map((k) => {
                  const active = kind === k;
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() => handleKindChange(k)}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-[var(--radius)] border px-3 py-1.5 text-sm font-medium transition-colors cursor-pointer",
                        active
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-transparent bg-secondary text-secondary-foreground hover:bg-[var(--control-hover)]",
                      )}
                    >
                      <KindIcon kind={k} size={15} />
                      {MEDIA_KIND_SINGULAR[k]}
                    </button>
                  );
                })}
              </div>
            </>
          ) : null}

          {/* Step 2: Title search OR selected item summary */}
          {!selected ? (
            <div className="space-y-3">
              <div className="search-field">
                <HugeiconsIcon
                  icon={Search01Icon}
                  size={16}
                  className="shrink-0"
                />
                <Input
                  autoFocus
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={`Search ${MEDIA_KIND_PROSE_PLURAL[kind]}…`}
                />
              </div>

              {!debouncedQuery && recentPicks.length > 0 ? (
                <div className="space-y-2">
                  <p className="text-xs font-medium text-muted-foreground px-0.5">
                    Recent picks
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {recentPicks.map((pick) => (
                      <button
                        key={pick.item.id}
                        type="button"
                        onClick={() => handleSelectRecentPick(pick.item)}
                        className="flex w-full items-center gap-2.5 rounded-[var(--radius)] border border-border bg-background p-2 text-left hover:bg-secondary/70 transition-colors cursor-pointer min-w-0"
                      >
                        <MediaPoster
                          src={pick.item.posterUrl}
                          alt={pick.item.title}
                          kind={pick.item.kind}
                          size="xs"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-foreground">
                            {pick.item.title}
                          </p>
                          <p className="truncate text-xs text-muted-foreground tabular-nums">
                            {pick.lastUnit} · {formatShortDate(pick.lastDate)}
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              {searchResultsQuery.isFetching ? (
                <p className="text-sm text-muted-foreground px-1">Searching…</p>
              ) : null}

              {searchResultsQuery.isError ? (
                <p className="text-sm text-destructive px-1" role="alert">
                  {searchResultsQuery.error instanceof Error
                    ? searchResultsQuery.error.message
                    : "Search failed."}
                </p>
              ) : null}

              {searchResultsQuery.data?.providerError ? (
                <div
                  role="status"
                  className="rounded-[var(--radius)] border border-border bg-[var(--warning)] px-3 py-2 text-sm text-[var(--warning-foreground)]"
                >
                  Upstream provider error: {searchResultsQuery.data.providerError}
                </div>
              ) : null}

              {searchResultsQuery.data ? (
                <div className="space-y-2 max-h-64 overflow-y-auto pr-0.5">
                  {searchResultsQuery.data.results.map((item) => (
                    <button
                      key={`${item.source}-${item.provider}-${item.externalId}`}
                      type="button"
                      onClick={() => handleSelectSearchResult(item)}
                      className="flex w-full items-center gap-3 rounded-[var(--radius)] border border-border bg-background p-2.5 text-left hover:bg-secondary/70 transition-colors cursor-pointer"
                    >
                      <MediaPoster
                        src={item.posterUrl}
                        alt={item.title}
                        kind={item.kind}
                        size="xs"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-medium text-foreground">
                            {item.title}
                          </span>
                          {item.year ? (
                            <span className="text-sm text-muted-foreground tabular-nums">
                              {item.year}
                            </span>
                          ) : null}
                        </div>
                        {item.subtitle ? (
                          <p className="truncate text-sm text-muted-foreground">
                            {item.subtitle}
                          </p>
                        ) : null}
                      </div>
                      {item.source === "local" ? (
                        <Badge variant="success">Logged before</Badge>
                      ) : (
                        <Badge variant="outline" className="uppercase">
                          {item.provider}
                        </Badge>
                      )}
                    </button>
                  ))}

                  {!searchResultsQuery.isFetching &&
                  searchResultsQuery.data.results.length === 0 ? (
                    <p className="text-sm text-muted-foreground px-1">
                      No matches found
                      {!searchResultsQuery.data.providerConfigured
                        ? " (upstream provider key not configured)"
                        : ""}
                      .
                    </p>
                  ) : null}
                </div>
              ) : null}

              <div className="pt-3 flex items-center justify-between gap-3 border-t border-border">
                <span className="text-sm text-muted-foreground">
                  Not listed or obscure title?
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleStartManual}
                >
                  <HugeiconsIcon icon={Add01Icon} size={15} />
                  Create Manual Entry
                </Button>
              </div>
            </div>
          ) : selected.mode === "manual" ? (
            <div className="space-y-4 rounded-[var(--radius)] border border-border bg-background p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-muted-foreground">
                  Manual {MEDIA_KIND_SINGULAR[selected.kind]}
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setSelected(null)}
                >
                  Change
                </Button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2 space-y-1.5">
                  <label className="block text-sm text-muted-foreground">
                    Title
                  </label>
                  <Input
                    autoFocus
                    required
                    value={selected.title}
                    onChange={(e) =>
                      setSelected({ ...selected, title: e.target.value })
                    }
                    placeholder="Title"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-sm text-muted-foreground">
                    Year
                  </label>
                  <Input
                    type="number"
                    min={1400}
                    max={2200}
                    value={selected.year}
                    onChange={(e) =>
                      setSelected({ ...selected, year: e.target.value })
                    }
                    placeholder="2026"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {selected.kind === "movie" ||
                selected.kind === "anime" ||
                selected.kind === "tv" ? (
                  <div className="space-y-1.5">
                    <label className="block text-sm text-muted-foreground">
                      {selected.kind === "movie"
                        ? "Runtime (minutes, optional)"
                        : "Min / episode (optional)"}
                    </label>
                    <Input
                      type="number"
                      min={1}
                      value={selected.runtimeMinutes}
                      onChange={(e) =>
                        setSelected({
                          ...selected,
                          runtimeMinutes: e.target.value,
                        })
                      }
                      placeholder={
                        selected.kind === "anime"
                          ? "24"
                          : selected.kind === "tv"
                            ? "45"
                            : "120"
                      }
                    />
                  </div>
                ) : null}
                {selected.kind === "book" ? (
                  <div className="space-y-1.5">
                    <label className="block text-sm text-muted-foreground">
                      Total pages (optional)
                    </label>
                    <Input
                      type="number"
                      min={1}
                      value={selected.pageCount}
                      onChange={(e) =>
                        setSelected({ ...selected, pageCount: e.target.value })
                      }
                      placeholder="350"
                    />
                  </div>
                ) : null}
                <div
                  className={cn(
                    "space-y-1.5",
                    selected.kind === "movie" ||
                      selected.kind === "anime" ||
                      selected.kind === "tv" ||
                      selected.kind === "book"
                      ? ""
                      : "sm:col-span-2",
                  )}
                >
                  <label className="block text-sm text-muted-foreground">
                    Poster URL (optional)
                  </label>
                  <Input
                    type="url"
                    value={selected.posterUrl}
                    onChange={(e) =>
                      setSelected({ ...selected, posterUrl: e.target.value })
                    }
                    placeholder="https://…"
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-3.5 rounded-[var(--radius)] border border-border bg-background p-3">
              <MediaPoster
                src={
                  selected.mode === "existing"
                    ? selected.posterUrl
                    : selected.candidate.posterUrl
                }
                alt={
                  selected.mode === "existing"
                    ? selected.title
                    : selected.candidate.title
                }
                kind={
                  selected.mode === "existing"
                    ? selected.kind
                    : selected.candidate.kind
                }
                size="sm"
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-base font-medium text-foreground">
                  {selected.mode === "existing"
                    ? selected.title
                    : selected.candidate.title}
                </p>
                <p className="truncate text-sm text-muted-foreground tabular-nums">
                  {MEDIA_KIND_SINGULAR[
                    selected.mode === "existing"
                      ? selected.kind
                      : selected.candidate.kind
                  ]}
                  {(selected.mode === "existing"
                    ? selected.year
                    : selected.candidate.year)
                    ? ` · ${
                        selected.mode === "existing"
                          ? selected.year
                          : selected.candidate.year
                      }`
                    : ""}
                  {runtimeMinutes
                    ? kind === "anime" || kind === "tv"
                      ? ` · ${formatDuration(runtimeMinutes)} / Episode`
                      : ` · ${formatDuration(runtimeMinutes)}`
                    : ""}
                  {pageCount ? ` · ${pageCount} pages` : ""}
                </p>
              </div>
              {!isEditing && !options.presetItem ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setSelected(null)}
                >
                  Change
                </Button>
              ) : null}
            </div>
          )}

          {/* Step 3: Category-tailored inputs */}
          {selected ? (
            <div className="space-y-5">
              {kind === "movie" ? (
                <div className="space-y-3">
                  <Tabs
                    value={movieMode}
                    onValueChange={(next) => {
                      if (next === "full" || next === "partial") {
                        setMovieMode(next);
                      }
                    }}
                  >
                    <TabsList>
                      <TabsTrigger value="full">Finished (100%)</TabsTrigger>
                      <TabsTrigger value="partial">Partial Watch</TabsTrigger>
                    </TabsList>
                  </Tabs>

                  {movieMode === "partial" ? (
                    <div className="grid grid-cols-3 gap-3">
                      <div className="space-y-1.5">
                        <label className="block text-sm text-muted-foreground">
                          Hours
                        </label>
                        <Input
                          type="number"
                          min={0}
                          max={24}
                          value={movieHours}
                          onChange={(e) => setMovieHours(e.target.value)}
                          placeholder="1"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="block text-sm text-muted-foreground">
                          Minutes
                        </label>
                        <Input
                          type="number"
                          min={0}
                          max={59}
                          value={movieMins}
                          onChange={(e) => setMovieMins(e.target.value)}
                          placeholder="15"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="block text-sm text-muted-foreground">
                          % (optional)
                        </label>
                        <Input
                          type="number"
                          min={1}
                          max={100}
                          step="0.5"
                          value={moviePercent}
                          onChange={(e) => setMoviePercent(e.target.value)}
                          placeholder={
                            moviePreviewPercent != null
                              ? `${moviePreviewPercent}%`
                              : "50"
                          }
                        />
                      </div>
                      {moviePreviewPercent != null && runtimeMinutes != null ? (
                        <p className="col-span-3 text-sm text-muted-foreground tabular-nums">
                          Auto-calculated progress:{" "}
                          <span className="font-medium text-foreground">
                            {moviePreviewPercent}%
                          </span>{" "}
                          of {formatDuration(runtimeMinutes)} runtime
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {kind === "tv" ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-2">
                    {EPISODE_QUICK_CHIPS.map((chip) => (
                      <Button
                        key={chip.label}
                        size="sm"
                        variant="outline"
                        onClick={() => handleEpisodeQuickChip(chip)}
                      >
                        {chip.label}
                      </Button>
                    ))}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    <div className="col-span-2 sm:col-span-1 space-y-1.5">
                      <label className="block text-sm text-muted-foreground">
                        Season
                      </label>
                      <NumberStepper
                        value={season}
                        onChange={setSeason}
                        min={0}
                        ariaLabel="season"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-sm text-muted-foreground">
                        Ep from
                      </label>
                      <NumberStepper
                        value={epStart}
                        onChange={handleEpStartChange}
                        min={1}
                        ariaLabel="starting episode"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-sm text-muted-foreground">
                        Ep to
                      </label>
                      <NumberStepper
                        value={epEnd}
                        onChange={setEpEnd}
                        min={Number(epStart) || 1}
                        ariaLabel="ending episode"
                      />
                    </div>
                  </div>

                  {baselinePrompt ? (
                    <div className="rounded-[var(--radius)] border border-border bg-background px-3.5 py-3 space-y-2.5">
                      <label className="flex items-start gap-3 cursor-pointer select-none">
                        <Checkbox
                          checked={baselineBeforeStart}
                          onCheckedChange={(checked) =>
                            setBaselineBeforeStart(Boolean(checked))
                          }
                          className="mt-0.5"
                        />
                        <span className="space-y-0.5">
                          <span className="block text-sm font-medium text-foreground">
                            {baselinePrompt.label}
                          </span>
                          <span className="block text-sm text-muted-foreground">
                            Saved as your lifetime baseline — won&apos;t add fake
                            entries to today&apos;s diary or activity chart.
                          </span>
                        </span>
                      </label>
                      {baselineBeforeStart &&
                      baselinePrompt.needsManualCount ? (
                        <div className="pl-7 space-y-1.5">
                          <label className="block text-sm text-muted-foreground">
                            Prior episodes count (optional)
                          </label>
                          <Input
                            type="number"
                            min={1}
                            value={manualBaselineEpisodes}
                            onChange={(e) =>
                              setManualBaselineEpisodes(e.target.value)
                            }
                            placeholder="e.g. 12"
                          />
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {kind === "anime" ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-2">
                    {EPISODE_QUICK_CHIPS.map((chip) => (
                      <Button
                        key={chip.label}
                        size="sm"
                        variant="outline"
                        onClick={() => handleEpisodeQuickChip(chip)}
                      >
                        {chip.label}
                      </Button>
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="block text-sm text-muted-foreground">
                        Ep from
                      </label>
                      <NumberStepper
                        value={epStart}
                        onChange={handleEpStartChange}
                        min={1}
                        ariaLabel="starting episode"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-sm text-muted-foreground">
                        Ep to
                      </label>
                      <NumberStepper
                        value={epEnd}
                        onChange={setEpEnd}
                        min={Number(epStart) || 1}
                        ariaLabel="ending episode"
                      />
                    </div>
                  </div>

                  {baselinePrompt ? (
                    <div className="rounded-[var(--radius)] border border-border bg-background px-3.5 py-3">
                      <label className="flex items-start gap-3 cursor-pointer select-none">
                        <Checkbox
                          checked={baselineBeforeStart}
                          onCheckedChange={(checked) =>
                            setBaselineBeforeStart(Boolean(checked))
                          }
                          className="mt-0.5"
                        />
                        <span className="space-y-0.5">
                          <span className="block text-sm font-medium text-foreground">
                            {baselinePrompt.label}
                          </span>
                          <span className="block text-sm text-muted-foreground">
                            Saved as your lifetime baseline — won&apos;t add fake
                            entries to today&apos;s diary or activity chart.
                          </span>
                        </span>
                      </label>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {kind === "game" ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-2">
                    {GAME_QUICK_CHIPS.map((chip) => (
                      <Button
                        key={chip.label}
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setGameHours(String(Math.floor(chip.minutes / 60)));
                          setGameMins(String(chip.minutes % 60));
                        }}
                      >
                        {chip.label}
                      </Button>
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="block text-sm text-muted-foreground">
                        Hours
                      </label>
                      <Input
                        type="number"
                        min={0}
                        max={100}
                        value={gameHours}
                        onChange={(e) => setGameHours(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-sm text-muted-foreground">
                        Minutes
                      </label>
                      <Input
                        type="number"
                        min={0}
                        max={59}
                        value={gameMins}
                        onChange={(e) => setGameMins(e.target.value)}
                      />
                    </div>
                  </div>
                </div>
              ) : null}

              {kind === "book" ? (
                <div className="space-y-3">
                  <Tabs
                    value={bookMode}
                    onValueChange={(next) => {
                      if (
                        next === "range" ||
                        next === "pages" ||
                        next === "percent"
                      ) {
                        setBookMode(next);
                      }
                    }}
                  >
                    <TabsList>
                      <TabsTrigger value="range">Page Range</TabsTrigger>
                      <TabsTrigger value="pages">Pages Read</TabsTrigger>
                      <TabsTrigger value="percent">%</TabsTrigger>
                    </TabsList>
                  </Tabs>

                  {bookMode === "range" ? (
                    <div className="space-y-3">
                      <div className="flex flex-wrap gap-2">
                        {BOOK_PAGE_QUICK_CHIPS.map((delta) => (
                          <Button
                            key={delta}
                            size="sm"
                            variant="outline"
                            onClick={() => handleBookRangeQuickAdd(delta)}
                          >
                            +{delta}p
                          </Button>
                        ))}
                        {pageCount && pageCount > 0 ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setPageEnd(String(pageCount))}
                          >
                            Finish (p. {pageCount})
                          </Button>
                        ) : null}
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1.5">
                          <label className="block text-sm text-muted-foreground">
                            From page
                          </label>
                          <NumberStepper
                            value={pageStart}
                            onChange={setPageStart}
                            min={1}
                            max={pageCount ?? undefined}
                            ariaLabel="starting page"
                          />
                        </div>
                        <div className="space-y-1.5">
                          <label className="block text-sm text-muted-foreground">
                            To page
                          </label>
                          <NumberStepper
                            value={pageEnd}
                            onChange={setPageEnd}
                            min={Number(pageStart) || 1}
                            max={pageCount ?? undefined}
                            placeholder={
                              pageStart
                                ? String(Number(pageStart) + 30)
                                : "48"
                            }
                            ariaLabel="ending page"
                          />
                        </div>
                      </div>
                      {bookRangePreview ? (
                        <p className="text-sm text-muted-foreground tabular-nums">
                          {bookRangePreview.read} pages
                          {bookRangePreview.pct != null
                            ? ` · ${bookRangePreview.pct}% of ${pageCount}p`
                            : ""}
                        </p>
                      ) : null}
                    </div>
                  ) : bookMode === "pages" ? (
                    <div className="space-y-3">
                      <div className="flex flex-wrap gap-2">
                        {BOOK_PAGE_QUICK_CHIPS.map((delta) => (
                          <Button
                            key={delta}
                            size="sm"
                            variant="outline"
                            onClick={() => handleBookPagesQuickAdd(delta)}
                          >
                            +{delta}p
                          </Button>
                        ))}
                      </div>
                      <div className="space-y-1.5">
                        <label className="block text-sm text-muted-foreground">
                          Pages read
                        </label>
                        <NumberStepper
                          value={pagesRead}
                          onChange={setPagesRead}
                          min={1}
                          max={pageCount ?? undefined}
                          placeholder="48"
                          ariaLabel="pages read"
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <label className="block text-sm text-muted-foreground">
                        Progress %
                      </label>
                      <Input
                        type="number"
                        min={1}
                        max={100}
                        step="0.5"
                        value={bookPercent}
                        onChange={(e) => setBookPercent(e.target.value)}
                        placeholder="45"
                      />
                    </div>
                  )}
                </div>
              ) : null}

              {/* Step 4: Date */}
              <div className="flex flex-wrap items-end gap-2.5">
                <div className="flex-1 min-w-44 space-y-1.5">
                  <label className="block text-sm text-muted-foreground">
                    Date
                  </label>
                  <DatePicker
                    value={loggedDate}
                    onChange={setLoggedDate}
                    ariaLabel="Log Date"
                  />
                </div>
                <Button
                  type="button"
                  variant={
                    loggedDate === getLocalDateString(0)
                      ? "default"
                      : "outline"
                  }
                  onClick={() => setLoggedDate(getLocalDateString(0))}
                >
                  Today
                </Button>
                <Button
                  type="button"
                  variant={
                    loggedDate === getLocalDateString(-1)
                      ? "default"
                      : "outline"
                  }
                  onClick={() => setLoggedDate(getLocalDateString(-1))}
                >
                  Yesterday
                </Button>
              </div>

              {/* Step 5: Optional collapsible context */}
              <div className="border-t border-border pt-4">
                <button
                  type="button"
                  onClick={() => setShowExtras((v) => !v)}
                  className="text-sm font-medium text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  {showExtras
                    ? "− Hide Rating, Tags & Note"
                    : "+ Add Rating, Tags or Note (Optional)"}
                </button>

                {showExtras ? (
                  <div className="mt-4 space-y-4">
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-sm text-muted-foreground">
                          Rating
                        </label>
                        <div className="flex items-center gap-1.5">
                          {rating ? (
                            <>
                              <button
                                type="button"
                                disabled={Number(rating) <= 0.5}
                                onClick={() => {
                                  const next = Math.max(
                                    0.5,
                                    Math.round((Number(rating) - 0.5) * 2) / 2,
                                  );
                                  setRating(String(next));
                                }}
                                aria-label="Decrease rating by 0.5"
                                className="inline-flex h-6 items-center justify-center rounded border border-border bg-secondary px-1.5 text-xs font-medium text-secondary-foreground transition-colors hover:bg-[var(--control-hover)] disabled:opacity-40 cursor-pointer tabular-nums"
                              >
                                −0.5
                              </button>
                              <span className="min-w-14 text-center text-sm font-medium text-foreground tabular-nums">
                                {rating} / 10
                              </span>
                              <button
                                type="button"
                                disabled={Number(rating) >= 10}
                                onClick={() => {
                                  const next = Math.min(
                                    10,
                                    Math.round((Number(rating) + 0.5) * 2) / 2,
                                  );
                                  setRating(String(next));
                                }}
                                aria-label="Increase rating by 0.5"
                                className="inline-flex h-6 items-center justify-center rounded border border-border bg-secondary px-1.5 text-xs font-medium text-secondary-foreground transition-colors hover:bg-[var(--control-hover)] disabled:opacity-40 cursor-pointer tabular-nums"
                              >
                                +0.5
                              </button>
                              <button
                                type="button"
                                onClick={() => setRating("")}
                                className="ml-1 text-xs text-muted-foreground hover:text-foreground underline underline-offset-2 cursor-pointer"
                              >
                                Clear
                              </button>
                            </>
                          ) : (
                            <span className="text-xs text-muted-foreground">
                              Unrated
                            </span>
                          )}
                        </div>
                      </div>
                      <div
                        role="radiogroup"
                        aria-label="Rating out of 10"
                        className="grid grid-cols-5 sm:grid-cols-10 gap-1.5"
                      >
                        {RATING_PILLS.map((val) => {
                          const numericRating = rating ? Number(rating) : null;
                          const isExact = numericRating === val;
                          const isHalfAbove =
                            numericRating != null &&
                            numericRating === val + 0.5;
                          const isHalfZero =
                            val === 1 && numericRating === 0.5;
                          const isHighlighted =
                            isExact || isHalfAbove || isHalfZero;
                          return (
                            <button
                              key={val}
                              type="button"
                              role="radio"
                              aria-checked={isExact}
                              onClick={() =>
                                setRating(isExact ? "" : String(val))
                              }
                              className={cn(
                                "h-9 rounded-[var(--radius)] border text-sm font-medium tabular-nums transition-colors cursor-pointer",
                                isHighlighted
                                  ? "border-primary bg-primary text-primary-foreground"
                                  : "border-transparent bg-secondary text-secondary-foreground hover:bg-[var(--control-hover)]",
                              )}
                            >
                              {isHalfAbove
                                ? `${val}.5`
                                : isHalfZero
                                  ? "0.5"
                                  : val}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-sm text-muted-foreground">
                        Tags
                      </label>
                      <div className="flex gap-2">
                        <Input
                          value={tagInput}
                          onChange={(e) => setTagInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === ",") {
                              e.preventDefault();
                              addTag(tagInput);
                            }
                          }}
                          placeholder="rewatch, co-op…"
                          className="flex-1"
                        />
                        <Button
                          variant="outline"
                          onClick={() => addTag(tagInput)}
                        >
                          Add
                        </Button>
                      </div>
                    </div>

                    {tags.length > 0 ? (
                      <div className="flex flex-wrap gap-2">
                        {tags.map((tag) => (
                          <Badge key={tag} variant="secondary" className="pr-1.5">
                            #{tag}
                            <button
                              type="button"
                              onClick={() =>
                                setTags(tags.filter((t) => t !== tag))
                              }
                              className="ml-0.5 rounded hover:bg-card p-0.5 cursor-pointer"
                              aria-label={`Remove tag ${tag}`}
                            >
                              <HugeiconsIcon icon={Cancel01Icon} size={13} />
                            </button>
                          </Badge>
                        ))}
                      </div>
                    ) : null}

                    {tagSuggestions.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {tagSuggestions.slice(0, 8).map((tag) => (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => addTag(tag)}
                            className="rounded-md border border-dashed border-border px-2.5 py-1 text-sm text-muted-foreground hover:text-foreground hover:border-foreground/40 cursor-pointer"
                          >
                            + {tag}
                          </button>
                        ))}
                      </div>
                    ) : null}

                    <div className="space-y-1.5">
                      <label className="block text-sm text-muted-foreground">
                        Diary note
                      </label>
                      <Textarea
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        onKeyDown={(e) => {
                          if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                            e.preventDefault();
                            if (selected && !saveMutation.isPending) {
                              e.currentTarget.form?.requestSubmit();
                            }
                          }
                        }}
                        placeholder="Quick thoughts…"
                        rows={2}
                      />
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}

          {formError ? (
            <p className="text-sm text-destructive" role="alert">
              {formError}
            </p>
          ) : null}

          <DialogFooter className="mt-auto">
            <Button variant="outline" onClick={closeQuickLog}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="default"
              disabled={!selected || saveMutation.isPending}
            >
              {saveMutation.isPending
                ? "Saving…"
                : isEditing
                  ? "Save Changes"
                  : "Save Entry"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
