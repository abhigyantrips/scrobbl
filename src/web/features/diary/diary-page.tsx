import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Add01Icon,
  Delete02Icon,
  Edit02Icon,
  Search01Icon,
  StarIcon,
  ViewOffIcon,
} from "@hugeicons/core-free-icons";
import { useEffect, useMemo, useState } from "react";
import {
  MEDIA_KINDS,
  type DiaryDayGroup,
  type MediaKind,
} from "../../../shared/types";
import { deleteLog, fetchDiary } from "@/lib/api";
import {
  formatDiaryDayHeading,
  formatLogUnit,
  formatSourceLabel,
  MEDIA_KIND_COLORS,
  MEDIA_KIND_LABELS,
} from "@/lib/format";
import { invalidateMediaQueries } from "@/lib/queries";
import { useQuickLog } from "@/lib/quick-log-context";
import { cn } from "@/lib/utils";
import { Empty } from "@/components/empty";
import { MediaPoster } from "@/components/media-poster";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

export function DiaryPage() {
  const [kind, setKind] = useState<"all" | MediaKind>("all");
  const [tag, setTag] = useState<string>("");
  const [searchText, setSearchText] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const { openQuickLog } = useQuickLog();
  const queryClient = useQueryClient();

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQ(searchText.trim()), 200);
    return () => clearTimeout(timer);
  }, [searchText]);

  const diaryQuery = useInfiniteQuery({
    queryKey: ["diary", kind, tag, debouncedQ, fromDate, toDate],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      fetchDiary({
        kind,
        tag: tag || undefined,
        q: debouncedQ || undefined,
        from: fromDate || undefined,
        to: toDate || undefined,
        cursor: pageParam,
        limit: 40,
      }),
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteLog(id),
    onSuccess: async () => {
      setConfirmDeleteId(null);
      await invalidateMediaQueries(queryClient);
    },
  });

  const mergedDays = useMemo(() => {
    const map = new Map<string, DiaryDayGroup>();
    for (const page of diaryQuery.data?.pages ?? []) {
      for (const group of page.days) {
        const existing = map.get(group.date);
        if (existing) {
          existing.entries.push(...group.entries);
        } else {
          map.set(group.date, {
            date: group.date,
            entries: [...group.entries],
          });
        }
      }
    }
    return Array.from(map.values());
  }, [diaryQuery.data?.pages]);

  const availableTags = diaryQuery.data?.pages[0]?.availableTags ?? [];
  const totalCount = diaryQuery.data?.pages[0]?.totalCount ?? 0;

  return (
    <main className="page-shell space-y-6">
      <div className="page-heading">
        <div>
          <h1>Diary</h1>
          <p className="tabular-nums">
            {totalCount} {totalCount === 1 ? "entry" : "entries"} matching
            current filters
          </p>
        </div>
        <Button
          variant="default"
          className="control-sized px-4"
          onClick={() =>
            openQuickLog({ kind: kind === "all" ? undefined : kind })
          }
        >
          <HugeiconsIcon icon={Add01Icon} size={16} />
          Log entry
        </Button>
      </div>

      {/* Filters Panel */}
      <Card size="sm" className="gap-4">
        {/* Category pills */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setKind("all");
              setTag("");
            }}
            className={cn(
              "rounded-[var(--radius)] border px-3.5 py-1.5 text-sm font-medium transition-colors cursor-pointer",
              kind === "all"
                ? "border-primary bg-primary text-primary-foreground"
                : "border-transparent bg-secondary text-secondary-foreground hover:bg-[var(--control-hover)]",
            )}
          >
            All
          </button>
          {MEDIA_KINDS.map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => {
                setKind(k);
                setTag("");
              }}
              className={cn(
                "rounded-[var(--radius)] border px-3.5 py-1.5 text-sm font-medium transition-colors cursor-pointer",
                kind === k
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-transparent bg-secondary text-secondary-foreground hover:bg-[var(--control-hover)]",
              )}
            >
              {MEDIA_KIND_LABELS[k]}
            </button>
          ))}
        </div>

        {/* Search & date filters */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div className="search-field sm:col-span-6">
            <HugeiconsIcon
              icon={Search01Icon}
              size={16}
              className="shrink-0"
            />
            <Input
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Filter by title or note…"
            />
          </div>
          <div className="sm:col-span-3">
            <Input
              type="date"
              aria-label="From date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
            />
          </div>
          <div className="sm:col-span-3">
            <Input
              type="date"
              aria-label="To date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
            />
          </div>
        </div>

        {/* Tag filter chips */}
        {availableTags.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-border">
            {tag ? (
              <button
                type="button"
                onClick={() => setTag("")}
                className="rounded-md border border-border bg-background px-2.5 py-1 text-sm text-muted-foreground hover:text-foreground cursor-pointer"
              >
                Clear #{tag}
              </button>
            ) : null}
            {availableTags.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTag(tag === t ? "" : t)}
                className={cn(
                  "rounded-md border px-2.5 py-1 text-sm font-medium transition-colors cursor-pointer",
                  tag === t
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-transparent bg-secondary text-secondary-foreground hover:bg-[var(--control-hover)]",
                )}
              >
                #{t}
              </button>
            ))}
          </div>
        ) : null}
      </Card>

      {/* Chronological Feed */}
      {diaryQuery.isLoading ? (
        <div className="loading-state">Loading diary…</div>
      ) : mergedDays.length === 0 ? (
        <Card>
          <Empty
            text="No consumption logs match your filters."
            action={
              <Button variant="outline" onClick={() => openQuickLog()}>
                Log something
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="space-y-8">
          {mergedDays.map((group) => (
            <section key={group.date} className="space-y-3">
              <h2 className="text-sm font-semibold text-muted-foreground border-b border-border pb-2 tabular-nums">
                {formatDiaryDayHeading(group.date)}
              </h2>
              <ul className="space-y-2.5">
                {group.entries.map((entry) => {
                  const sourceLabel = formatSourceLabel(entry.source);
                  const isConfirming = confirmDeleteId === entry.id;
                  return (
                    <li
                      key={entry.id}
                      className="group rounded-[var(--panel-radius)] border border-border bg-card px-4 py-3.5 transition-colors hover:border-foreground/25"
                    >
                      <div className="flex items-start gap-3.5">
                        <Link
                          to="/item/$id"
                          params={{ id: entry.itemId }}
                          className="shrink-0 mt-0.5"
                        >
                          <MediaPoster
                            src={entry.item.posterUrl}
                            alt={entry.item.title}
                            kind={entry.kind}
                            size="sm"
                          />
                        </Link>

                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2 min-w-0">
                              <Link
                                to="/item/$id"
                                params={{ id: entry.itemId }}
                                className="truncate font-semibold text-base text-foreground hover:underline"
                              >
                                {entry.item.title}
                              </Link>
                              {entry.item.ignored ? (
                                <Tooltip>
                                  <TooltipTrigger
                                    render={
                                      <span
                                        tabIndex={0}
                                        aria-label="Ignored — hidden from public API"
                                        className="inline-flex items-center text-muted-foreground hover:text-foreground transition-colors cursor-default shrink-0"
                                      />
                                    }
                                  >
                                    <HugeiconsIcon
                                      icon={ViewOffIcon}
                                      size={15}
                                    />
                                  </TooltipTrigger>
                                  <TooltipContent>
                                    Ignored — hidden from public API
                                  </TooltipContent>
                                </Tooltip>
                              ) : null}
                              {entry.item.year ? (
                                <span className="text-sm text-muted-foreground tabular-nums">
                                  {entry.item.year}
                                </span>
                              ) : null}
                            </div>

                            <div className="flex items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                              <Button
                                size="icon-sm"
                                variant="ghost"
                                onClick={() =>
                                  openQuickLog({ editLog: entry })
                                }
                                title="Edit entry"
                                aria-label="Edit entry"
                              >
                                <HugeiconsIcon icon={Edit02Icon} size={15} />
                              </Button>
                              {isConfirming ? (
                                <>
                                  <Button
                                    size="xs"
                                    variant="destructive"
                                    disabled={deleteMutation.isPending}
                                    onClick={() =>
                                      deleteMutation.mutate(entry.id)
                                    }
                                  >
                                    Delete
                                  </Button>
                                  <Button
                                    size="xs"
                                    variant="ghost"
                                    onClick={() => setConfirmDeleteId(null)}
                                  >
                                    Cancel
                                  </Button>
                                </>
                              ) : (
                                <Button
                                  size="icon-sm"
                                  variant="ghost"
                                  onClick={() => setConfirmDeleteId(entry.id)}
                                  title="Delete entry"
                                  aria-label="Delete entry"
                                >
                                  <HugeiconsIcon
                                    icon={Delete02Icon}
                                    size={15}
                                  />
                                </Button>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <Badge className={MEDIA_KIND_COLORS[entry.kind].badge}>
                              {formatLogUnit(entry)}
                            </Badge>
                            {entry.rating != null ? (
                              <Badge
                                variant="outline"
                                className="text-amber-600 dark:text-amber-400"
                              >
                                <HugeiconsIcon icon={StarIcon} size={13} />
                                {entry.rating}
                              </Badge>
                            ) : null}
                            {sourceLabel ? (
                              <Badge variant="outline">{sourceLabel}</Badge>
                            ) : null}
                            {entry.tags.map((t) => (
                              <button
                                key={t}
                                type="button"
                                onClick={() => setTag(t)}
                                className="rounded-md bg-secondary px-2 py-0.5 text-sm text-secondary-foreground hover:bg-[var(--control-hover)] transition-colors cursor-pointer"
                              >
                                #{t}
                              </button>
                            ))}
                          </div>

                          {entry.note ? (
                            <p className="text-sm text-muted-foreground whitespace-pre-wrap pt-1 leading-relaxed">
                              {entry.note}
                            </p>
                          ) : null}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}

          {diaryQuery.hasNextPage ? (
            <div className="flex justify-center pt-2">
              <Button
                variant="outline"
                onClick={() => diaryQuery.fetchNextPage()}
                disabled={diaryQuery.isFetchingNextPage}
              >
                {diaryQuery.isFetchingNextPage ? "Loading…" : "Load more"}
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </main>
  );
}
