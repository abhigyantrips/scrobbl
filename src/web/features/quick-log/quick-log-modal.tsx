import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  MEDIA_KINDS,
  type MediaItem,
  type MediaKind,
  type SearchResultItem,
} from "../../../shared/types";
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
  formatLogUnit,
  getLocalDateString,
  MEDIA_KIND_SINGULAR,
} from "@/lib/format";
import { invalidateMediaQueries } from "@/lib/queries";
import { useQuickLog } from "@/lib/quick-log-context";
import { cn } from "@/lib/utils";
import { DatePicker } from "@/components/date-picker";
import { KindIcon } from "@/components/media-poster";
import { SelectField } from "@/components/select-field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { ExtrasSection } from "./extras-section";
import { KindMetricsFields } from "./kind-metrics-fields";
import { MediaSearchStep } from "./media-search-step";
import { ManualEntryForm, SelectedTargetCard } from "./target-summary";
import {
  DEFAULT_TAG_SUGGESTIONS,
  getKnownPriorSeasonEpisodes,
  mediaItemToTarget,
  pad2,
  type BaselinePrompt,
  type EpisodeQuickChip,
  type RecentPick,
  type SelectedTarget,
} from "./types";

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
        setMovieMode(editLog.progressPercent === 100 ? "full" : "partial");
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

  const tagsQuery = useQuery({
    queryKey: ["diary", "tags-hint"],
    queryFn: () => fetchDiary({ limit: 1 }),
    enabled: isOpen,
    staleTime: 60_000,
  });

  const recentPicksQuery = useQuery({
    queryKey: ["diary", "recent-picks", kind],
    queryFn: () => fetchDiary({ kind, limit: 20 }),
    enabled: isOpen && !isEditing && !selected,
    staleTime: 30_000,
  });

  const recentPicks = useMemo<RecentPick[]>(() => {
    const seen = new Set<string>();
    const picks: RecentPick[] = [];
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

  const baselinePrompt = useMemo<BaselinePrompt | null>(() => {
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

    return { label, needsManualCount };
  }, [isEditing, selected, epStart, season, suggestionQuery.data]);

  const tagSuggestions = useMemo(() => {
    const existing = tagsQuery.data?.availableTags ?? [];
    return Array.from(
      new Set([...existing, ...DEFAULT_TAG_SUGGESTIONS]),
    ).filter((t) => !tags.includes(t));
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

  const handleEpisodeQuickChip = (chip: EpisodeQuickChip) => {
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
          {/* Step 1: Category selector */}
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
            <MediaSearchStep
              kind={kind}
              searchQuery={searchQuery}
              onSearchQueryChange={setSearchQuery}
              debouncedQuery={debouncedQuery}
              recentPicks={recentPicks}
              searchData={searchResultsQuery.data}
              isFetching={searchResultsQuery.isFetching}
              isError={searchResultsQuery.isError}
              error={searchResultsQuery.error}
              onSelectRecentPick={handleSelectRecentPick}
              onSelectSearchResult={handleSelectSearchResult}
              onStartManual={handleStartManual}
            />
          ) : selected.mode === "manual" ? (
            <ManualEntryForm
              target={selected}
              onChange={setSelected}
              onClear={() => setSelected(null)}
            />
          ) : (
            <SelectedTargetCard
              selected={selected}
              kind={kind}
              runtimeMinutes={runtimeMinutes}
              pageCount={pageCount}
              canChange={!isEditing && !options.presetItem}
              onClear={() => setSelected(null)}
            />
          )}

          {/* Step 3-5: Metrics, date, optional context */}
          {selected ? (
            <div className="space-y-5">
              <KindMetricsFields
                kind={kind}
                runtimeMinutes={runtimeMinutes}
                pageCount={pageCount}
                movieMode={movieMode}
                setMovieMode={setMovieMode}
                movieHours={movieHours}
                setMovieHours={setMovieHours}
                movieMins={movieMins}
                setMovieMins={setMovieMins}
                moviePercent={moviePercent}
                setMoviePercent={setMoviePercent}
                moviePreviewPercent={moviePreviewPercent}
                season={season}
                setSeason={setSeason}
                epStart={epStart}
                onEpStartChange={handleEpStartChange}
                epEnd={epEnd}
                setEpEnd={setEpEnd}
                onEpisodeQuickChip={handleEpisodeQuickChip}
                baselinePrompt={baselinePrompt}
                baselineBeforeStart={baselineBeforeStart}
                setBaselineBeforeStart={setBaselineBeforeStart}
                manualBaselineEpisodes={manualBaselineEpisodes}
                setManualBaselineEpisodes={setManualBaselineEpisodes}
                gameHours={gameHours}
                setGameHours={setGameHours}
                gameMins={gameMins}
                setGameMins={setGameMins}
                bookMode={bookMode}
                setBookMode={setBookMode}
                pageStart={pageStart}
                setPageStart={setPageStart}
                pageEnd={pageEnd}
                setPageEnd={setPageEnd}
                pagesRead={pagesRead}
                setPagesRead={setPagesRead}
                bookPercent={bookPercent}
                setBookPercent={setBookPercent}
                bookRangePreview={bookRangePreview}
                onBookRangeQuickAdd={handleBookRangeQuickAdd}
                onBookPagesQuickAdd={handleBookPagesQuickAdd}
              />

              {/* Date */}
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
                    loggedDate === getLocalDateString(0) ? "default" : "outline"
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

              <ExtrasSection
                showExtras={showExtras}
                onToggleExtras={() => setShowExtras((v) => !v)}
                rating={rating}
                setRating={setRating}
                tags={tags}
                setTags={setTags}
                tagInput={tagInput}
                setTagInput={setTagInput}
                tagSuggestions={tagSuggestions}
                onAddTag={addTag}
                note={note}
                setNote={setNote}
                canSubmit={Boolean(selected) && !saveMutation.isPending}
              />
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
