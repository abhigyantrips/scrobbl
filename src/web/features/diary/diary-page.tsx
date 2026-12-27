import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Cancel01Icon,
  Search01Icon,
  Tag01Icon,
} from "@hugeicons/core-free-icons";
import { useEffect, useMemo, useState } from "react";
import type { DateRange } from "react-day-picker";
import {
  MEDIA_KINDS,
  type ConsumptionLogWithItem,
  type DiaryDayGroup,
  type MediaKind,
} from "../../../shared/types";
import type { DiarySearch } from "@/routes/diary";
import { deleteLog, fetchDiary } from "@/lib/api";
import {
  formatDiaryDayHeading,
  formatLogUnit,
  MEDIA_KIND_LABELS,
} from "@/lib/format";
import { invalidateMediaQueries } from "@/lib/queries";
import { useQuickLog } from "@/lib/quick-log-context";
import { cn } from "@/lib/utils";
import {
  DateRangePicker,
  formatDateRangeToYmd,
} from "@/components/date-range-picker";
import { DiaryLedger } from "@/components/diary-ledger";
import { Empty } from "@/components/empty";
import { DiaryListSkeleton } from "@/components/page-skeletons";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

function parseYmd(ymd: string | undefined): Date | undefined {
  if (!ymd) return undefined;
  const [y, m, d] = ymd.split("-").map(Number);
  if (!y || !m || !d) return undefined;
  return new Date(y, m - 1, d);
}

export function DiaryPage() {
  const search = useSearch({ from: "/diary" });
  const navigate = useNavigate({ from: "/diary" });

  const kind: "all" | MediaKind = search.kind ?? "all";
  const tag = search.tag ?? "";
  const debouncedQ = search.q ?? "";
  const fromDate = search.from ?? "";
  const toDate = search.to ?? fromDate;

  const [searchText, setSearchText] = useState(debouncedQ);
  const [tagPopoverOpen, setTagPopoverOpen] = useState(false);
  const [entryToDelete, setEntryToDelete] =
    useState<ConsumptionLogWithItem | null>(null);

  const updateSearch = (patch: Partial<DiarySearch>) => {
    void navigate({
      search: (prev) => {
        const next: DiarySearch = { ...prev, ...patch };
        return {
          kind: next.kind || undefined,
          tag: next.tag || undefined,
          q: next.q || undefined,
          from: next.from || undefined,
          to: next.to || undefined,
        };
      },
      replace: true,
    });
  };

  const setKind = (nextKind: "all" | MediaKind) => {
    updateSearch({
      kind: nextKind === "all" ? undefined : nextKind,
      tag: undefined,
    });
  };

  const setTag = (nextTag: string) => {
    updateSearch({ tag: nextTag || undefined });
  };

  const dateRange = useMemo<DateRange | undefined>(() => {
    const from = parseYmd(search.from);
    if (!from) return undefined;
    const to = parseYmd(search.to) ?? from;
    return { from, to };
  }, [search.from, search.to]);

  const setDateRange = (next: DateRange | undefined) => {
    if (!next?.from) {
      updateSearch({ from: undefined, to: undefined });
      return;
    }
    const nextFrom = formatDateRangeToYmd(next.from);
    const nextTo = next.to ? formatDateRangeToYmd(next.to) : nextFrom;
    updateSearch({ from: nextFrom, to: nextTo });
  };

  const { openQuickLog } = useQuickLog();
  const queryClient = useQueryClient();

  useEffect(() => {
    setSearchText(debouncedQ);
  }, [debouncedQ]);

  useEffect(() => {
    const trimmed = searchText.trim();
    if (trimmed === debouncedQ) return;
    const timer = setTimeout(() => {
      updateSearch({ q: trimmed || undefined });
    }, 200);
    return () => clearTimeout(timer);
  }, [searchText, debouncedQ]);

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
      setEntryToDelete(null);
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
      </div>

      {/* Compact Filters Toolbar */}
      <Card size="sm" className="gap-3">
        {/* Category pills + Tags popover */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setKind("all")}
              className={cn(
                "rounded-[var(--radius)] border px-3 py-1.5 text-sm font-medium transition-colors cursor-pointer",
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
                onClick={() => setKind(k)}
                className={cn(
                  "rounded-[var(--radius)] border px-3 py-1.5 text-sm font-medium transition-colors cursor-pointer",
                  kind === k
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-transparent bg-secondary text-secondary-foreground hover:bg-[var(--control-hover)]",
                )}
              >
                {MEDIA_KIND_LABELS[k]}
              </button>
            ))}
          </div>

          {availableTags.length > 0 ? (
            <Popover open={tagPopoverOpen} onOpenChange={setTagPopoverOpen}>
              <PopoverTrigger
                render={
                  <Button
                    type="button"
                    size="sm"
                    variant={tag ? "default" : "outline"}
                    className="h-9 shrink-0"
                  />
                }
              >
                <HugeiconsIcon icon={Tag01Icon} size={14} />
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
                        setTag("");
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
                        setTag(tag === t ? "" : t);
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
        </div>

        {/* Search & date filters */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
          <div className="search-field sm:col-span-7">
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
          <div className="sm:col-span-5">
            <DateRangePicker value={dateRange} onChange={setDateRange} />
          </div>
        </div>

        {/* Active tag chip */}
        {tag ? (
          <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-border">
            <Badge variant="secondary" className="gap-1 pr-1.5">
              #{tag}
              <button
                type="button"
                aria-label={`Remove #${tag} filter`}
                onClick={() => setTag("")}
                className="rounded hover:bg-card p-0.5 cursor-pointer"
              >
                <HugeiconsIcon icon={Cancel01Icon} size={12} />
              </button>
            </Badge>
          </div>
        ) : null}
      </Card>

      {/* Chronological Feed */}
      {diaryQuery.isLoading ? (
        <DiaryListSkeleton />
      ) : mergedDays.length === 0 ? (
        <Card>
          <Empty
            text="No consumption logs match your filters."
            action={
              <Button variant="outline" onClick={() => openQuickLog()}>
                Log Entry
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="space-y-6">
          <Card>
            <CardContent>
              <DiaryLedger
                days={mergedDays}
                variant="full"
                onEdit={(entry) => openQuickLog({ editLog: entry })}
                onRequestDelete={(entry) => setEntryToDelete(entry)}
                onTagClick={(t) => setTag(t)}
              />
            </CardContent>
          </Card>

          {diaryQuery.hasNextPage ? (
            <div className="flex justify-center pt-2">
              <Button
                variant="outline"
                onClick={() => diaryQuery.fetchNextPage()}
                disabled={diaryQuery.isFetchingNextPage}
              >
                {diaryQuery.isFetchingNextPage ? "Loading…" : "Load More"}
              </Button>
            </div>
          ) : null}
        </div>
      )}

      <AlertDialog
        open={Boolean(entryToDelete)}
        onOpenChange={(open) => {
          if (!open && !deleteMutation.isPending) setEntryToDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete diary entry?</AlertDialogTitle>
            <AlertDialogDescription>
              {entryToDelete ? (
                <>
                  Remove{" "}
                  <span className="font-medium text-foreground">
                    {entryToDelete.item.title}
                  </span>{" "}
                  ({formatLogUnit(entryToDelete)} on{" "}
                  {formatDiaryDayHeading(entryToDelete.loggedDate)})? This
                  cannot be undone.
                </>
              ) : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMutation.isPending}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={deleteMutation.isPending}
              onClick={() => {
                if (entryToDelete) {
                  deleteMutation.mutate(entryToDelete.id);
                }
              }}
            >
              {deleteMutation.isPending ? "Deleting…" : "Delete Entry"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  );
}
