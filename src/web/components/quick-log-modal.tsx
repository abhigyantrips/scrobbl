import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Add01Icon,
  Cancel01Icon,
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
import {
  getLocalDateString,
  MEDIA_KIND_SINGULAR,
} from "@/lib/format";
import { invalidateMediaQueries } from "@/lib/queries";
import { useQuickLog } from "@/lib/quick-log-context";
import { cn } from "@/lib/utils";
import { KindIcon, MediaPoster } from "./media-poster";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Dialog, DialogContent } from "./ui/dialog";
import { Input, Textarea } from "./ui/input";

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
  { label: "30m", minutes: 30 },
  { label: "1h", minutes: 60 },
  { label: "2h", minutes: 120 },
  { label: "3h", minutes: 180 },
];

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
          : `I've already watched S01 E01–E${pad2(start - 1)} before (${start - 1} eps)`
        : knownTotal != null
          ? `I've already watched everything before S${pad2(s)} E${pad2(start)} (${knownTotal.toLocaleString()} eps)`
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
        title={isEditing ? "Edit Diary Entry" : "Log Consumption"}
        description={
          isEditing
            ? "Update duration, episode range, date, or notes."
            : "Record what happened on the day it happened."
        }
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Step 1: Category pills */}
          {!isEditing && !options.presetItem ? (
            <div className="flex flex-wrap gap-1.5">
              {MEDIA_KINDS.map((k) => {
                const active = kind === k;
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={() => {
                      setKind(k);
                      setSelected(null);
                      setSearchQuery("");
                      setDebouncedQuery("");
                      setBaselineBeforeStart(false);
                      setManualBaselineEpisodes("");
                    }}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors cursor-pointer",
                      active
                        ? "border-primary bg-primary text-primary-foreground"
                        : "bg-background text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    <KindIcon kind={k} size={13} />
                    {MEDIA_KIND_SINGULAR[k]}
                  </button>
                );
              })}
            </div>
          ) : null}

          {/* Step 2: Title search OR selected item summary */}
          {!selected ? (
            <div className="space-y-2.5">
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">
                  <HugeiconsIcon icon={Search01Icon} size={15} />
                </span>
                <Input
                  autoFocus
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={`Search ${MEDIA_KIND_SINGULAR[kind].toLowerCase()}s…`}
                  className="pl-9"
                />
              </div>

              {searchResultsQuery.isFetching ? (
                <p className="text-xs text-muted-foreground px-1">Searching…</p>
              ) : null}

              {searchResultsQuery.data ? (
                <div className="space-y-1.5 max-h-60 overflow-y-auto pr-0.5">
                  {searchResultsQuery.data.results.map((item) => (
                    <button
                      key={`${item.source}-${item.provider}-${item.externalId}`}
                      type="button"
                      onClick={() => handleSelectSearchResult(item)}
                      className="flex w-full items-center gap-3 rounded-lg border bg-background p-2 text-left hover:bg-muted/60 transition-colors cursor-pointer"
                    >
                      <MediaPoster
                        src={item.posterUrl}
                        alt={item.title}
                        kind={item.kind}
                        size="xs"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-medium">
                            {item.title}
                          </span>
                          {item.year ? (
                            <span className="text-xs text-muted-foreground tabular-nums">
                              {item.year}
                            </span>
                          ) : null}
                        </div>
                        {item.subtitle ? (
                          <p className="truncate text-xs text-muted-foreground">
                            {item.subtitle}
                          </p>
                        ) : null}
                      </div>
                      {item.source === "local" ? (
                        <Badge variant="success">Logged before</Badge>
                      ) : (
                        <Badge variant="outline" className="uppercase text-[10px]">
                          {item.provider}
                        </Badge>
                      )}
                    </button>
                  ))}

                  {!searchResultsQuery.isFetching &&
                  searchResultsQuery.data.results.length === 0 ? (
                    <p className="text-xs text-muted-foreground px-1">
                      No matches found
                      {!searchResultsQuery.data.providerConfigured
                        ? " (upstream provider key not configured)"
                        : ""}
                      .
                    </p>
                  ) : null}
                </div>
              ) : null}

              <div className="pt-1 flex items-center justify-between border-t">
                <span className="text-xs text-muted-foreground">
                  Not listed or obscure title?
                </span>
                <Button
                  size="xs"
                  variant="outline"
                  onClick={handleStartManual}
                >
                  <HugeiconsIcon icon={Add01Icon} size={13} />
                  Create manual entry
                </Button>
              </div>
            </div>
          ) : selected.mode === "manual" ? (
            <div className="space-y-3 rounded-lg border bg-muted/30 p-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Manual {MEDIA_KIND_SINGULAR[selected.kind]}
                </span>
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => setSelected(null)}
                >
                  Change
                </Button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div className="sm:col-span-2">
                  <label className="text-xs text-muted-foreground">Title</label>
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
                <div>
                  <label className="text-xs text-muted-foreground">Year</label>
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
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {selected.kind === "movie" ||
                selected.kind === "anime" ||
                selected.kind === "tv" ? (
                  <div>
                    <label className="text-xs text-muted-foreground">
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
                  <div>
                    <label className="text-xs text-muted-foreground">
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
                  className={
                    selected.kind === "movie" ||
                    selected.kind === "anime" ||
                    selected.kind === "tv" ||
                    selected.kind === "book"
                      ? ""
                      : "sm:col-span-2"
                  }
                >
                  <label className="text-xs text-muted-foreground">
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
            <div className="flex items-center gap-3 rounded-lg border bg-muted/30 p-2.5">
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
                <p className="truncate text-sm font-medium">
                  {selected.mode === "existing"
                    ? selected.title
                    : selected.candidate.title}
                </p>
                <p className="truncate text-xs text-muted-foreground tabular-nums">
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
                      ? ` · ${runtimeMinutes}m/ep`
                      : ` · ${runtimeMinutes}m`
                    : ""}
                  {pageCount ? ` · ${pageCount} pages` : ""}
                </p>
              </div>
              {!isEditing && !options.presetItem ? (
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => setSelected(null)}
                >
                  Change
                </Button>
              ) : null}
            </div>
          )}

          {/* Step 3: Category-tailored inputs */}
          {selected ? (
            <div className="space-y-4">
              {kind === "movie" ? (
                <div className="space-y-3">
                  <div className="inline-flex rounded-lg border bg-muted/50 p-0.5">
                    <button
                      type="button"
                      onClick={() => setMovieMode("full")}
                      className={cn(
                        "rounded-md px-3 py-1 text-xs font-medium cursor-pointer",
                        movieMode === "full"
                          ? "bg-card text-foreground shadow-2xs"
                          : "text-muted-foreground",
                      )}
                    >
                      Finished (100%)
                    </button>
                    <button
                      type="button"
                      onClick={() => setMovieMode("partial")}
                      className={cn(
                        "rounded-md px-3 py-1 text-xs font-medium cursor-pointer",
                        movieMode === "partial"
                          ? "bg-card text-foreground shadow-2xs"
                          : "text-muted-foreground",
                      )}
                    >
                      Partial watch
                    </button>
                  </div>

                  {movieMode === "partial" ? (
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="text-xs text-muted-foreground">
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
                      <div>
                        <label className="text-xs text-muted-foreground">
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
                      <div>
                        <label className="text-xs text-muted-foreground">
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
                      {moviePreviewPercent != null ? (
                        <p className="col-span-3 text-xs text-muted-foreground tabular-nums">
                          Auto-calculated progress:{" "}
                          <span className="font-medium text-foreground">
                            {moviePreviewPercent}%
                          </span>{" "}
                          of {runtimeMinutes}m runtime
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {kind === "tv" ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="text-xs text-muted-foreground">
                        Season
                      </label>
                      <Input
                        type="number"
                        min={0}
                        value={season}
                        onChange={(e) => setSeason(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="text-xs text-muted-foreground">
                        Ep from
                      </label>
                      <Input
                        type="number"
                        min={1}
                        value={epStart}
                        onChange={(e) => {
                          setEpStart(e.target.value);
                          if (
                            !epEnd ||
                            Number(epEnd) < Number(e.target.value)
                          ) {
                            setEpEnd(e.target.value);
                          }
                        }}
                      />
                    </div>
                    <div>
                      <label className="text-xs text-muted-foreground">
                        Ep to
                      </label>
                      <Input
                        type="number"
                        min={Number(epStart) || 1}
                        value={epEnd}
                        onChange={(e) => setEpEnd(e.target.value)}
                      />
                    </div>
                  </div>

                  {baselinePrompt ? (
                    <div className="rounded-lg border bg-muted/30 px-3 py-2.5 space-y-2">
                      <label className="flex items-start gap-2.5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={baselineBeforeStart}
                          onChange={(e) =>
                            setBaselineBeforeStart(e.target.checked)
                          }
                          className="mt-0.5 h-4 w-4 rounded border-input accent-primary cursor-pointer"
                        />
                        <span className="space-y-0.5">
                          <span className="block text-xs font-medium text-foreground">
                            {baselinePrompt.label}
                          </span>
                          <span className="block text-[11px] text-muted-foreground">
                            Saved as your lifetime baseline — won&apos;t add fake
                            entries to today&apos;s diary or activity chart.
                          </span>
                        </span>
                      </label>
                      {baselineBeforeStart &&
                      baselinePrompt.needsManualCount ? (
                        <div className="pl-6">
                          <label className="text-[11px] text-muted-foreground">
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
                            className="h-8 text-xs mt-0.5"
                          />
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {kind === "anime" ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-xs text-muted-foreground">
                        Ep from
                      </label>
                      <Input
                        type="number"
                        min={1}
                        value={epStart}
                        onChange={(e) => {
                          setEpStart(e.target.value);
                          if (
                            !epEnd ||
                            Number(epEnd) < Number(e.target.value)
                          ) {
                            setEpEnd(e.target.value);
                          }
                        }}
                      />
                    </div>
                    <div>
                      <label className="text-xs text-muted-foreground">
                        Ep to
                      </label>
                      <Input
                        type="number"
                        min={Number(epStart) || 1}
                        value={epEnd}
                        onChange={(e) => setEpEnd(e.target.value)}
                      />
                    </div>
                  </div>

                  {baselinePrompt ? (
                    <div className="rounded-lg border bg-muted/30 px-3 py-2.5">
                      <label className="flex items-start gap-2.5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={baselineBeforeStart}
                          onChange={(e) =>
                            setBaselineBeforeStart(e.target.checked)
                          }
                          className="mt-0.5 h-4 w-4 rounded border-input accent-primary cursor-pointer"
                        />
                        <span className="space-y-0.5">
                          <span className="block text-xs font-medium text-foreground">
                            {baselinePrompt.label}
                          </span>
                          <span className="block text-[11px] text-muted-foreground">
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
                <div className="space-y-2.5">
                  <div className="flex flex-wrap gap-1.5">
                    {GAME_QUICK_CHIPS.map((chip) => (
                      <Button
                        key={chip.label}
                        size="xs"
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
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-xs text-muted-foreground">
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
                    <div>
                      <label className="text-xs text-muted-foreground">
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
                  <div className="inline-flex rounded-lg border bg-muted/50 p-0.5">
                    {(
                      [
                        ["range", "Page range"],
                        ["pages", "Pages read"],
                        ["percent", "%"],
                      ] as const
                    ).map(([mode, label]) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setBookMode(mode)}
                        className={cn(
                          "rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer",
                          bookMode === mode
                            ? "bg-card text-foreground shadow-2xs"
                            : "text-muted-foreground",
                        )}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  {bookMode === "range" ? (
                    <div className="space-y-1.5">
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="text-xs text-muted-foreground">
                            From page
                          </label>
                          <Input
                            type="number"
                            min={1}
                            value={pageStart}
                            onChange={(e) => setPageStart(e.target.value)}
                          />
                        </div>
                        <div>
                          <label className="text-xs text-muted-foreground">
                            To page
                          </label>
                          <Input
                            type="number"
                            min={Number(pageStart) || 1}
                            value={pageEnd}
                            onChange={(e) => setPageEnd(e.target.value)}
                            placeholder={
                              pageStart
                                ? String(Number(pageStart) + 30)
                                : "48"
                            }
                          />
                        </div>
                      </div>
                      {bookRangePreview ? (
                        <p className="text-xs text-muted-foreground tabular-nums">
                          {bookRangePreview.read} pages
                          {bookRangePreview.pct != null
                            ? ` · ${bookRangePreview.pct}% of ${pageCount}p`
                            : ""}
                        </p>
                      ) : null}
                    </div>
                  ) : bookMode === "pages" ? (
                    <div>
                      <label className="text-xs text-muted-foreground">
                        Pages read
                      </label>
                      <Input
                        type="number"
                        min={1}
                        value={pagesRead}
                        onChange={(e) => setPagesRead(e.target.value)}
                        placeholder="48"
                      />
                    </div>
                  ) : (
                    <div>
                      <label className="text-xs text-muted-foreground">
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
              <div className="flex flex-wrap items-end gap-2">
                <div className="flex-1 min-w-36">
                  <label className="text-xs text-muted-foreground">Date</label>
                  <Input
                    type="date"
                    value={loggedDate}
                    onChange={(e) => setLoggedDate(e.target.value)}
                    required
                  />
                </div>
                <Button
                  size="sm"
                  variant={
                    loggedDate === getLocalDateString(0)
                      ? "secondary"
                      : "outline"
                  }
                  onClick={() => setLoggedDate(getLocalDateString(0))}
                >
                  Today
                </Button>
                <Button
                  size="sm"
                  variant={
                    loggedDate === getLocalDateString(-1)
                      ? "secondary"
                      : "outline"
                  }
                  onClick={() => setLoggedDate(getLocalDateString(-1))}
                >
                  Yesterday
                </Button>
              </div>

              {/* Step 5: Optional collapsible context */}
              <div className="border-t pt-3">
                <button
                  type="button"
                  onClick={() => setShowExtras((v) => !v)}
                  className="text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  {showExtras
                    ? "− Hide rating, tags & note"
                    : "+ Add rating, tags or note (optional)"}
                </button>

                {showExtras ? (
                  <div className="mt-3 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div>
                        <label className="text-xs text-muted-foreground">
                          Rating (0.5–10)
                        </label>
                        <Input
                          type="number"
                          min={0.5}
                          max={10}
                          step={0.5}
                          value={rating}
                          onChange={(e) => setRating(e.target.value)}
                          placeholder="8.5"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="text-xs text-muted-foreground">
                          Tags
                        </label>
                        <div className="flex gap-1.5">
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
                          />
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => addTag(tagInput)}
                          >
                            Add
                          </Button>
                        </div>
                      </div>
                    </div>

                    {tags.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {tags.map((tag) => (
                          <Badge key={tag} variant="secondary" className="pr-1">
                            #{tag}
                            <button
                              type="button"
                              onClick={() =>
                                setTags(tags.filter((t) => t !== tag))
                              }
                              className="ml-0.5 rounded hover:bg-background p-0.5 cursor-pointer"
                              aria-label={`Remove tag ${tag}`}
                            >
                              <HugeiconsIcon icon={Cancel01Icon} size={11} />
                            </button>
                          </Badge>
                        ))}
                      </div>
                    ) : null}

                    {tagSuggestions.length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {tagSuggestions.slice(0, 8).map((tag) => (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => addTag(tag)}
                            className="rounded-md border border-dashed px-2 py-0.5 text-[11px] text-muted-foreground hover:text-foreground hover:border-foreground/40 cursor-pointer"
                          >
                            + {tag}
                          </button>
                        ))}
                      </div>
                    ) : null}

                    <div>
                      <label className="text-xs text-muted-foreground">
                        Diary note
                      </label>
                      <Textarea
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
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
            <p className="text-xs text-destructive" role="alert">
              {formError}
            </p>
          ) : null}

          <div className="flex items-center justify-end gap-2 pt-2 border-t">
            <Button variant="ghost" onClick={closeQuickLog}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={!selected || saveMutation.isPending}
            >
              {saveMutation.isPending
                ? "Saving…"
                : isEditing
                  ? "Save changes"
                  : "Save entry"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
