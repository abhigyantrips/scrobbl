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
import { MediaPoster } from "@/components/media-poster";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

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

  // Merge paginated day groups seamlessly across cursor pages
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
    <main className="mx-auto max-w-6xl px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl font-medium tracking-tight">
            Diary
          </h1>
          <p className="text-sm text-muted-foreground tabular-nums">
            {totalCount} {totalCount === 1 ? "entry" : "entries"} matching
            current filters
          </p>
        </div>
        <Button
          size="sm"
          onClick={() =>
            openQuickLog({ kind: kind === "all" ? undefined : kind })
          }
        >
          <HugeiconsIcon icon={Add01Icon} size={15} />
          Log entry
        </Button>
      </div>

      {/* Category tabs */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => {
            setKind("all");
            setTag("");
          }}
          className={cn(
            "rounded-full border px-3 py-1 text-xs font-medium transition-colors cursor-pointer",
            kind === "all"
              ? "border-primary bg-primary text-primary-foreground"
              : "bg-card text-muted-foreground hover:text-foreground",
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
              "rounded-full border px-3 py-1 text-xs font-medium transition-colors cursor-pointer",
              kind === k
                ? "border-primary bg-primary text-primary-foreground"
                : "bg-card text-muted-foreground hover:text-foreground",
            )}
          >
            {MEDIA_KIND_LABELS[k]}
          </button>
        ))}
      </div>

      {/* Search & date filters */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
        <div className="relative sm:col-span-6">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">
            <HugeiconsIcon icon={Search01Icon} size={15} />
          </span>
          <Input
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Filter by title or note…"
            className="pl-9"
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
        <div className="flex flex-wrap items-center gap-1.5">
          {tag ? (
            <button
              type="button"
              onClick={() => setTag("")}
              className="rounded-md border px-2 py-0.5 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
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
                "rounded-md border px-2 py-0.5 text-xs transition-colors cursor-pointer",
                tag === t
                  ? "border-primary bg-primary text-primary-foreground"
                  : "bg-card text-muted-foreground hover:text-foreground",
              )}
            >
              #{t}
            </button>
          ))}
        </div>
      ) : null}

      {/* Chronological Feed */}
      {diaryQuery.isLoading ? (
        <p className="py-12 text-center text-sm text-muted-foreground">
          Loading diary…
        </p>
      ) : mergedDays.length === 0 ? (
        <div className="rounded-xl border bg-card py-14 text-center space-y-3">
          <p className="text-sm text-muted-foreground">
            No consumption logs match your filters.
          </p>
          <Button size="sm" variant="outline" onClick={() => openQuickLog()}>
            Log something
          </Button>
        </div>
      ) : (
        <div className="space-y-7">
          {mergedDays.map((group) => (
            <section key={group.date} className="space-y-2.5">
              <h2 className="font-serif text-sm font-medium text-muted-foreground border-b pb-1.5 tabular-nums">
                {formatDiaryDayHeading(group.date)}
              </h2>
              <ul className="space-y-2">
                {group.entries.map((entry) => {
                  const sourceLabel = formatSourceLabel(entry.source);
                  const isConfirming = confirmDeleteId === entry.id;
                  return (
                    <li
                      key={entry.id}
                      className="group rounded-xl border bg-card px-3.5 py-3 shadow-2xs transition-colors hover:border-foreground/20"
                    >
                      <div className="flex items-start gap-3">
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

                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2 min-w-0">
                              <Link
                                to="/item/$id"
                                params={{ id: entry.itemId }}
                                className="truncate font-medium text-sm sm:text-base hover:underline"
                              >
                                {entry.item.title}
                              </Link>
                              {entry.item.year ? (
                                <span className="text-xs text-muted-foreground tabular-nums">
                                  {entry.item.year}
                                </span>
                              ) : null}
                            </div>

                            <div className="flex items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                              <Button
                                size="xs"
                                variant="ghost"
                                onClick={() =>
                                  openQuickLog({ editLog: entry })
                                }
                                title="Edit entry"
                              >
                                <HugeiconsIcon icon={Edit02Icon} size={13} />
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
                                  size="xs"
                                  variant="ghost"
                                  onClick={() => setConfirmDeleteId(entry.id)}
                                  title="Delete entry"
                                >
                                  <HugeiconsIcon
                                    icon={Delete02Icon}
                                    size={13}
                                  />
                                </Button>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge className={MEDIA_KIND_COLORS[entry.kind].badge}>
                              {formatLogUnit(entry)}
                            </Badge>
                            {entry.rating != null ? (
                              <Badge variant="outline" className="text-amber-600 dark:text-amber-400">
                                <HugeiconsIcon icon={StarIcon} size={11} />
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
                                className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground hover:text-foreground cursor-pointer"
                              >
                                #{t}
                              </button>
                            ))}
                          </div>

                          {entry.note ? (
                            <p className="text-sm text-muted-foreground whitespace-pre-wrap pt-1">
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
