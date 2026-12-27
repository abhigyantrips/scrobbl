import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Add01Icon,
  Cancel01Icon,
  GridViewIcon,
  Menu01Icon,
  Search01Icon,
  StarIcon,
  Tag01Icon,
  ViewOffIcon,
} from "@hugeicons/core-free-icons";
import { useEffect, useState, type CSSProperties } from "react";
import type {
  LibraryItemSummary,
  LibrarySort,
  MediaKind,
} from "../../../shared/types";
import type { LibrarySearch, LibraryViewMode } from "@/routes/library.$kind";
import { fetchLibrary } from "@/lib/api";
import {
  formatDuration,
  formatHoursCompact,
  formatRelativeTime,
  MEDIA_KIND_LABELS,
  MEDIA_KIND_PROSE_PLURAL,
  MEDIA_KIND_SINGULAR,
} from "@/lib/format";
import { useQuickLog } from "@/lib/quick-log-context";
import { cn } from "@/lib/utils";
import { Empty } from "@/components/empty";
import { KindIcon, MediaPoster } from "@/components/media-poster";
import { LibraryGridSkeleton } from "@/components/page-skeletons";
import { SelectField } from "@/components/select-field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

function getSortMetricLabel(kind: MediaKind): string {
  switch (kind) {
    case "game":
      return "Most Played";
    case "book":
      return "Most Pages";
    case "tv":
    case "anime":
      return "Most Episodes";
    case "movie":
      return "Most Watched";
  }
}

function formatCardMetric(kind: MediaKind, entry: LibraryItemSummary): string {
  switch (kind) {
    case "game": {
      const minutes =
        entry.totalMinutes > 0
          ? entry.totalMinutes
          : (entry.storeLifetimeMinutes ?? 0);
      const timeStr = minutes > 0 ? formatDuration(minutes) : null;
      if (timeStr && entry.logCount > 1) {
        return `${timeStr} · ${entry.logCount} Sessions`;
      }
      if (timeStr) return timeStr;
      return `${entry.logCount} ${entry.logCount === 1 ? "Session" : "Sessions"}`;
    }
    case "tv":
    case "anime": {
      const totalEps =
        entry.totalEpisodes + (entry.item.baselineEpisodes ?? 0);
      if (totalEps > 0) {
        const epText = `${totalEps.toLocaleString()} ${totalEps === 1 ? "Episode" : "Episodes"}`;
        return entry.totalMinutes > 0
          ? `${epText} · ${formatHoursCompact(entry.totalMinutes)}`
          : epText;
      }
      return `${entry.logCount} ${entry.logCount === 1 ? "entry" : "entries"}`;
    }
    case "book": {
      if (entry.totalPages > 0) {
        return entry.item.pageCount
          ? `${entry.totalPages.toLocaleString()} / ${entry.item.pageCount.toLocaleString()}p`
          : `${entry.totalPages.toLocaleString()} pages`;
      }
      return `${entry.logCount} ${entry.logCount === 1 ? "Session" : "Sessions"}`;
    }
    case "movie": {
      if (entry.logCount > 1) {
        return entry.totalMinutes > 0
          ? `${formatDuration(entry.totalMinutes)} · ${entry.logCount} watches`
          : `${entry.logCount} watches`;
      }
      return entry.totalMinutes > 0
        ? formatDuration(entry.totalMinutes)
        : "Watched";
    }
  }
}

function PosterCardImage({
  src,
  alt,
  kind,
}: {
  src: string | null;
  alt: string;
  kind: MediaKind;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-secondary text-muted-foreground">
        <KindIcon kind={kind} size={32} />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      onError={() => setFailed(true)}
      className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
    />
  );
}

export function MediaLibraryPage({
  kind,
  slug,
}: {
  kind: MediaKind;
  slug: string;
}) {
  const search = useSearch({ from: "/library/$kind" });
  const navigate = useNavigate({ from: "/library/$kind" });
  const { openQuickLog } = useQuickLog();

  const sort: LibrarySort = search.sort ?? "recent";
  const viewMode: LibraryViewMode = search.view ?? "grid";
  const tag = search.tag ?? "";
  const debouncedQ = search.q ?? "";

  const [searchText, setSearchText] = useState(debouncedQ);
  const [tagPopoverOpen, setTagPopoverOpen] = useState(false);

  const updateSearch = (patch: Partial<LibrarySearch>) => {
    void navigate({
      params: { kind: slug },
      search: (prev) => {
        const next: LibrarySearch = { ...prev, ...patch };
        return {
          q: next.q || undefined,
          tag: next.tag || undefined,
          sort: next.sort && next.sort !== "recent" ? next.sort : undefined,
          view: next.view === "list" ? "list" : undefined,
        };
      },
      replace: true,
    });
  };

  useEffect(() => {
    setSearchText(debouncedQ);
  }, [debouncedQ, kind]);

  useEffect(() => {
    const trimmed = searchText.trim();
    if (trimmed === debouncedQ) return;
    const timer = setTimeout(() => {
      updateSearch({ q: trimmed || undefined });
    }, 200);
    return () => clearTimeout(timer);
  }, [searchText, debouncedQ]);

  const libraryQuery = useQuery({
    queryKey: ["library", kind, debouncedQ, tag, sort],
    queryFn: () =>
      fetchLibrary(kind, {
        q: debouncedQ || undefined,
        tag: tag || undefined,
        sort,
      }),
    placeholderData: keepPreviousData,
  });

  const data = libraryQuery.data;
  const summary = data?.summary;
  const availableTags = data?.availableTags ?? [];

  const subtitleParts: string[] = [];
  if (summary) {
    subtitleParts.push(
      `${summary.totalItems.toLocaleString()} ${summary.totalItems === 1 ? "title" : "titles"}`,
    );
    if (kind === "book" && summary.totalPages > 0) {
      subtitleParts.push(`${summary.totalPages.toLocaleString()} pages read`);
    } else if ((kind === "tv" || kind === "anime") && summary.totalEpisodes > 0) {
      subtitleParts.push(
        `${summary.totalEpisodes.toLocaleString()} ${summary.totalEpisodes === 1 ? "Episode" : "Episodes"}`,
      );
    } else if (summary.totalMinutes > 0) {
      subtitleParts.push(`${formatHoursCompact(summary.totalMinutes)} logged`);
    }
    if (summary.totalLogs > 0) {
      subtitleParts.push(
        `${summary.totalLogs.toLocaleString()} ${summary.totalLogs === 1 ? "entry" : "entries"}`,
      );
    }
  }

  return (
    <main className="page-shell space-y-6">
      {/* Page Heading */}
      <div className="page-heading">
        <div>
          <h1>{MEDIA_KIND_LABELS[kind]}</h1>
          <p className="tabular-nums">
            {subtitleParts.length > 0
              ? subtitleParts.join(" · ")
              : `Your ${MEDIA_KIND_PROSE_PLURAL[kind]} history`}
          </p>
        </div>

        <Button
          variant="outline"
          className="control-sized px-3.5"
          onClick={() => openQuickLog({ kind })}
        >
          <HugeiconsIcon icon={Add01Icon} size={15} />
          Log {MEDIA_KIND_SINGULAR[kind]}
        </Button>
      </div>

      {/* Slim Filter & Sort Toolbar */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="search-field flex-1 min-w-52">
          <HugeiconsIcon
            icon={Search01Icon}
            size={16}
            className="shrink-0"
          />
          <Input
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder={`Search ${MEDIA_KIND_PROSE_PLURAL[kind]}…`}
          />
          {searchText ? (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setSearchText("");
                updateSearch({ q: undefined });
              }}
              className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <HugeiconsIcon icon={Cancel01Icon} size={14} />
            </button>
          ) : null}
        </div>

        {availableTags.length > 0 ? (
          <Popover open={tagPopoverOpen} onOpenChange={setTagPopoverOpen}>
            <PopoverTrigger
              render={
                <Button
                  type="button"
                  variant={tag ? "default" : "outline"}
                  className="h-10 shrink-0"
                />
              }
            >
              <HugeiconsIcon icon={Tag01Icon} size={15} />
              <span>{tag ? `#${tag}` : "Tags"}</span>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-64 p-2.5">
              <div className="flex items-center justify-between gap-2 pb-2 mb-2 border-b border-border">
                <span className="text-xs font-medium text-muted-foreground">
                  Filter by tag
                </span>
                {tag ? (
                  <button
                    type="button"
                    onClick={() => {
                      updateSearch({ tag: undefined });
                      setTagPopoverOpen(false);
                    }}
                    className="text-xs text-muted-foreground hover:text-foreground underline underline-offset-2 cursor-pointer"
                  >
                    Clear
                  </button>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-56 overflow-y-auto">
                {availableTags.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => {
                      updateSearch({ tag: tag === t ? undefined : t });
                      setTagPopoverOpen(false);
                    }}
                    className={cn(
                      "rounded-md border px-2 py-1 text-xs font-medium transition-colors cursor-pointer",
                      tag === t
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-transparent bg-secondary text-secondary-foreground hover:bg-[var(--control-hover)]",
                    )}
                  >
                    #{t}
                  </button>
                ))}
              </div>
            </PopoverContent>
          </Popover>
        ) : null}

        <div className="w-40 shrink-0">
          <SelectField
            label="Sort titles"
            value={sort}
            onValueChange={(next) =>
              updateSearch({ sort: next as LibrarySort })
            }
            options={[
              { value: "recent", label: "Most Recent" },
              { value: "time", label: getSortMetricLabel(kind) },
              { value: "rating", label: "Highest Rated" },
              { value: "logs", label: "Most Entries" },
              { value: "title", label: "Title A–Z" },
            ]}
          />
        </div>

        <div
          className="inline-flex items-center rounded-[var(--radius)] border border-border bg-secondary p-0.5 h-10 shrink-0"
          role="group"
          aria-label="Layout mode"
        >
          <button
            type="button"
            aria-label="Poster grid"
            title="Poster grid"
            aria-pressed={viewMode === "grid"}
            onClick={() => updateSearch({ view: undefined })}
            className={cn(
              "inline-flex h-8 w-8 items-center justify-center rounded-[calc(var(--radius)-4px)] transition-colors cursor-pointer",
              viewMode === "grid"
                ? "bg-card text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <HugeiconsIcon icon={GridViewIcon} size={15} />
          </button>
          <button
            type="button"
            aria-label="List view"
            title="List view"
            aria-pressed={viewMode === "list"}
            onClick={() => updateSearch({ view: "list" })}
            className={cn(
              "inline-flex h-8 w-8 items-center justify-center rounded-[calc(var(--radius)-4px)] transition-colors cursor-pointer",
              viewMode === "list"
                ? "bg-card text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <HugeiconsIcon icon={Menu01Icon} size={15} />
          </button>
        </div>
      </div>

      {tag ? (
        <div className="flex flex-wrap items-center gap-2 -mt-2">
          <Badge variant="secondary" className="gap-1 pr-1.5">
            #{tag}
            <button
              type="button"
              aria-label={`Remove #${tag} filter`}
              onClick={() => updateSearch({ tag: undefined })}
              className="rounded hover:bg-card p-0.5 cursor-pointer"
            >
              <HugeiconsIcon icon={Cancel01Icon} size={12} />
            </button>
          </Badge>
        </div>
      ) : null}

      {/* Gallery / List */}
      {libraryQuery.isLoading ? (
        <LibraryGridSkeleton mode={viewMode} />
      ) : libraryQuery.error || !data ? (
        <div className="error-banner" role="alert">
          {libraryQuery.error instanceof Error
            ? libraryQuery.error.message
            : "Failed to load library"}
        </div>
      ) : data.items.length === 0 ? (
        <Card>
          <Empty
            text={
              debouncedQ || tag
                ? `No ${MEDIA_KIND_PROSE_PLURAL[kind]} match your filters.`
                : `No ${MEDIA_KIND_PROSE_PLURAL[kind]} logged yet.`
            }
            action={
              debouncedQ || tag ? (
                <Button
                  variant="outline"
                  onClick={() => {
                    setSearchText("");
                    updateSearch({ q: undefined, tag: undefined });
                  }}
                >
                  Clear Filters
                </Button>
              ) : (
                <Button onClick={() => openQuickLog({ kind })}>
                  <HugeiconsIcon icon={Add01Icon} size={15} />
                  Log Your First {MEDIA_KIND_SINGULAR[kind]}
                </Button>
              )
            }
          />
        </Card>
      ) : viewMode === "grid" ? (
        <div
          className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4"
          style={
            { "--media-accent": `var(--accent-${kind})` } as CSSProperties
          }
        >
          {data.items.map((entry) => (
            <Link
              key={entry.item.id}
              to="/item/$id"
              params={{ id: entry.item.id }}
              className="poster-card group flex flex-col overflow-hidden rounded-[var(--panel-radius)] border bg-card hover:no-underline min-w-0"
            >
              <div className="relative aspect-[2/3] w-full overflow-hidden bg-secondary">
                <PosterCardImage
                  src={entry.item.posterUrl}
                  alt={entry.item.title}
                  kind={entry.item.kind}
                />

                {entry.averageRating != null || entry.item.ignored ? (
                  <div className="pointer-events-none absolute top-2 right-2 flex items-center gap-1">
                    {entry.item.ignored ? (
                      <span
                        className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-black/70 text-white/90 backdrop-blur-xs"
                        title="Ignored — hidden from public API"
                      >
                        <HugeiconsIcon icon={ViewOffIcon} size={12} />
                      </span>
                    ) : null}
                    {entry.averageRating != null ? (
                      <span className="inline-flex items-center gap-0.5 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] font-medium text-amber-300 backdrop-blur-xs tabular-nums">
                        <HugeiconsIcon icon={StarIcon} size={11} />
                        {entry.averageRating}
                      </span>
                    ) : null}
                  </div>
                ) : null}
              </div>

              <div className="px-3 py-2.5 space-y-0.5 min-w-0">
                <p className="truncate text-sm font-semibold text-foreground leading-snug">
                  <span>{entry.item.title}</span>
                  {entry.item.year ? (
                    <span className="ml-1 font-normal text-muted-foreground tabular-nums">
                      ({entry.item.year})
                    </span>
                  ) : null}
                </p>
                <p className="truncate text-xs text-muted-foreground tabular-nums">
                  {formatCardMetric(kind, entry)}
                </p>
              </div>
            </Link>
          ))}
        </div>
      ) : (
        <Card>
          <CardContent>
            <ul className="divide-y divide-border">
              {data.items.map((entry) => (
                <li
                  key={entry.item.id}
                  className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0"
                >
                  <Link
                    to="/item/$id"
                    params={{ id: entry.item.id }}
                    className="flex items-center gap-3 min-w-0 flex-1 hover:no-underline group"
                  >
                    <MediaPoster
                      src={entry.item.posterUrl}
                      alt={entry.item.title}
                      kind={entry.item.kind}
                      size="xs"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="truncate font-medium text-sm text-foreground group-hover:underline">
                          {entry.item.title}
                        </span>
                        {entry.item.year ? (
                          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                            ({entry.item.year})
                          </span>
                        ) : null}
                        {entry.averageRating != null ? (
                          <span className="inline-flex shrink-0 items-center gap-0.5 text-xs font-medium text-amber-600 dark:text-amber-400 tabular-nums">
                            <HugeiconsIcon icon={StarIcon} size={12} />
                            {entry.averageRating}
                          </span>
                        ) : null}
                      </div>
                      {entry.item.subtitle ? (
                        <p className="truncate text-xs text-muted-foreground">
                          {entry.item.subtitle}
                        </p>
                      ) : null}
                    </div>
                  </Link>

                  <div className="text-right shrink-0 space-y-0.5">
                    <p className="font-mono text-xs font-medium text-foreground tabular-nums">
                      {formatCardMetric(kind, entry)}
                    </p>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {entry.lastLoggedAt
                        ? formatRelativeTime(entry.lastLoggedAt)
                        : "No logs"}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </main>
  );
}
