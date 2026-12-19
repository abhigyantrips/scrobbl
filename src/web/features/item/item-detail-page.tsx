import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Add01Icon,
  ArrowLeft01Icon,
  Delete02Icon,
  Edit02Icon,
  StarIcon,
} from "@hugeicons/core-free-icons";
import { useState, type FormEvent } from "react";
import {
  deleteLog,
  fetchItemDetail,
  updateMediaItem,
} from "@/lib/api";
import {
  formatDiaryDayHeading,
  formatDuration,
  formatLogUnit,
  formatSourceLabel,
  MEDIA_KIND_COLORS,
  MEDIA_KIND_SINGULAR,
} from "@/lib/format";
import { invalidateMediaQueries } from "@/lib/queries";
import { useQuickLog } from "@/lib/quick-log-context";
import { MediaPoster } from "@/components/media-poster";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

export function ItemDetailPage({ itemId }: { itemId: string }) {
  const { openQuickLog } = useQuickLog();
  const queryClient = useQueryClient();
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [editItemOpen, setEditItemOpen] = useState(false);

  // Item metadata edit form state
  const [editTitle, setEditTitle] = useState("");
  const [editSubtitle, setEditSubtitle] = useState("");
  const [editYear, setEditYear] = useState("");
  const [editPosterUrl, setEditPosterUrl] = useState("");
  const [editRuntime, setEditRuntime] = useState("");
  const [editPages, setEditPages] = useState("");
  const [editError, setEditError] = useState<string | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ["item", itemId],
    queryFn: () => fetchItemDetail(itemId),
  });

  const deleteMutation = useMutation({
    mutationFn: (logId: string) => deleteLog(logId),
    onSuccess: async () => {
      setConfirmDeleteId(null);
      await invalidateMediaQueries(queryClient, itemId);
    },
  });

  const patchItemMutation = useMutation({
    mutationFn: (payload: Parameters<typeof updateMediaItem>[1]) =>
      updateMediaItem(itemId, payload),
    onSuccess: async () => {
      setEditItemOpen(false);
      await invalidateMediaQueries(queryClient, itemId);
    },
    onError: (err) => {
      setEditError(
        err instanceof Error ? err.message : "Failed to update metadata",
      );
    },
  });

  const openMetadataModal = () => {
    if (!data) return;
    setEditError(null);
    setEditTitle(data.item.title);
    setEditSubtitle(data.item.subtitle ?? "");
    setEditYear(data.item.year != null ? String(data.item.year) : "");
    setEditPosterUrl(data.item.posterUrl ?? "");
    setEditRuntime(
      data.item.runtimeMinutes != null ? String(data.item.runtimeMinutes) : "",
    );
    setEditPages(
      data.item.pageCount != null ? String(data.item.pageCount) : "",
    );
    setEditItemOpen(true);
  };

  const handleSaveMetadata = (event: FormEvent) => {
    event.preventDefault();
    setEditError(null);
    patchItemMutation.mutate({
      title: editTitle.trim(),
      subtitle: editSubtitle.trim() || null,
      year: editYear.trim() ? Number.parseInt(editYear, 10) : null,
      posterUrl: editPosterUrl.trim() || null,
      runtimeMinutes: editRuntime.trim()
        ? Number.parseInt(editRuntime, 10)
        : null,
      pageCount: editPages.trim() ? Number.parseInt(editPages, 10) : null,
    });
  };

  if (isLoading) {
    return (
      <div className="mx-auto max-w-4xl px-4 sm:px-6 py-10 text-sm text-muted-foreground">
        Loading title…
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="mx-auto max-w-4xl px-4 sm:px-6 py-10 space-y-3">
        <Link
          to="/diary"
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <HugeiconsIcon icon={ArrowLeft01Icon} size={14} />
          Back to diary
        </Link>
        <p className="text-sm text-destructive">
          {error instanceof Error ? error.message : "Item not found"}
        </p>
      </div>
    );
  }

  const { item, totals, storeLifetime, logs } = data;

  const headlineMetric = (() => {
    switch (item.kind) {
      case "game":
        return `${formatDuration(totals.totalMinutes)} logged across ${totals.logCount} ${totals.logCount === 1 ? "session" : "sessions"}`;
      case "movie":
        return `${totals.logCount} ${totals.logCount === 1 ? "log" : "logs"}${totals.totalMinutes > 0 ? ` · ${formatDuration(totals.totalMinutes)} watched` : ""}`;
      case "tv":
      case "anime":
        return `${totals.totalEpisodes} ${totals.totalEpisodes === 1 ? "episode" : "episodes"} logged across ${totals.logCount} ${totals.logCount === 1 ? "entry" : "entries"}`;
      case "book":
        return `${totals.totalPages.toLocaleString()} pages logged across ${totals.logCount} ${totals.logCount === 1 ? "session" : "sessions"}`;
    }
  })();

  return (
    <main className="mx-auto max-w-4xl px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      <Link
        to="/diary"
        className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
      >
        <HugeiconsIcon icon={ArrowLeft01Icon} size={14} />
        Back to Diary
      </Link>

      {/* Hero Header */}
      <Card className="p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row gap-5">
          <MediaPoster
            src={item.posterUrl}
            alt={item.title}
            kind={item.kind}
            size="lg"
          />

          <div className="min-w-0 flex-1 space-y-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Badge className={MEDIA_KIND_COLORS[item.kind].badge}>
                  {MEDIA_KIND_SINGULAR[item.kind]}
                </Badge>
                {item.year ? (
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {item.year}
                  </span>
                ) : null}
                {item.runtimeMinutes ? (
                  <span className="text-xs text-muted-foreground tabular-nums">
                    · {formatDuration(item.runtimeMinutes)}
                  </span>
                ) : null}
                {item.pageCount ? (
                  <span className="text-xs text-muted-foreground tabular-nums">
                    · {item.pageCount} pages
                  </span>
                ) : null}
              </div>

              <h1 className="font-serif text-2xl sm:text-3xl font-medium tracking-tight">
                {item.title}
              </h1>
              {item.subtitle ? (
                <p className="text-sm text-muted-foreground">{item.subtitle}</p>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1 text-sm">
              <span className="font-medium tabular-nums">{headlineMetric}</span>
              {totals.averageRating != null ? (
                <Badge
                  variant="outline"
                  className="text-amber-600 dark:text-amber-400"
                >
                  <HugeiconsIcon icon={StarIcon} size={11} />
                  {totals.averageRating} avg
                </Badge>
              ) : null}
            </div>

            {storeLifetime.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {storeLifetime.map((ref) => (
                  <Badge
                    key={`${ref.platform}-${ref.externalGameId}`}
                    variant="secondary"
                  >
                    {ref.platform === "steam" ? "Steam" : "Epic"} lifetime:{" "}
                    {formatDuration(ref.playtimeMinutes)}
                  </Badge>
                ))}
              </div>
            ) : null}

            <div className="flex flex-wrap gap-2 pt-2">
              <Button
                size="sm"
                onClick={() => openQuickLog({ presetItem: item })}
              >
                <HugeiconsIcon icon={Add01Icon} size={15} />
                Log another
              </Button>
              <Button size="sm" variant="outline" onClick={openMetadataModal}>
                <HugeiconsIcon icon={Edit02Icon} size={14} />
                Edit metadata
              </Button>
            </div>
          </div>
        </div>
      </Card>

      {/* Session / Log History */}
      <Card>
        <CardHeader>
          <CardTitle>History ({logs.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {logs.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No entries logged yet for this title.
            </p>
          ) : (
            <ul className="divide-y">
              {logs.map((log) => {
                const sourceLabel = formatSourceLabel(log.source);
                const isConfirming = confirmDeleteId === log.id;
                return (
                  <li
                    key={log.id}
                    className="group py-3 first:pt-0 last:pb-0 space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-medium text-muted-foreground tabular-nums">
                          {formatDiaryDayHeading(log.loggedDate)}
                        </span>
                        <Badge className={MEDIA_KIND_COLORS[log.kind].badge}>
                          {formatLogUnit(log)}
                        </Badge>
                        {log.rating != null ? (
                          <Badge
                            variant="outline"
                            className="text-amber-600 dark:text-amber-400"
                          >
                            <HugeiconsIcon icon={StarIcon} size={11} />
                            {log.rating}
                          </Badge>
                        ) : null}
                        {sourceLabel ? (
                          <Badge variant="outline">{sourceLabel}</Badge>
                        ) : null}
                      </div>

                      <div className="flex items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                        <Button
                          size="xs"
                          variant="ghost"
                          onClick={() =>
                            openQuickLog({ editLog: { ...log, item } })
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
                              onClick={() => deleteMutation.mutate(log.id)}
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
                            onClick={() => setConfirmDeleteId(log.id)}
                            title="Delete entry"
                          >
                            <HugeiconsIcon icon={Delete02Icon} size={13} />
                          </Button>
                        )}
                      </div>
                    </div>

                    {log.tags.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {log.tags.map((tag) => (
                          <span
                            key={tag}
                            className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground"
                          >
                            #{tag}
                          </span>
                        ))}
                      </div>
                    ) : null}

                    {log.note ? (
                      <p className="text-sm text-muted-foreground whitespace-pre-wrap">
                        {log.note}
                      </p>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      {/* Edit Metadata Dialog */}
      <Dialog open={editItemOpen} onOpenChange={setEditItemOpen}>
        <DialogContent
          title="Edit Title Metadata"
          description="Override poster, runtime, or page count if upstream data is off."
        >
          <form onSubmit={handleSaveMetadata} className="space-y-3">
            <div>
              <label className="text-xs text-muted-foreground">Title</label>
              <Input
                required
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div className="sm:col-span-2">
                <label className="text-xs text-muted-foreground">
                  Subtitle / Author
                </label>
                <Input
                  value={editSubtitle}
                  onChange={(e) => setEditSubtitle(e.target.value)}
                />
              </div>
              <div>
                <label className="text-xs text-muted-foreground">Year</label>
                <Input
                  type="number"
                  min={1400}
                  max={2200}
                  value={editYear}
                  onChange={(e) => setEditYear(e.target.value)}
                />
              </div>
            </div>
            <div>
              <label className="text-xs text-muted-foreground">
                Poster URL
              </label>
              <Input
                type="url"
                value={editPosterUrl}
                onChange={(e) => setEditPosterUrl(e.target.value)}
                placeholder="https://…"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs text-muted-foreground">
                  Runtime (minutes)
                </label>
                <Input
                  type="number"
                  min={1}
                  value={editRuntime}
                  onChange={(e) => setEditRuntime(e.target.value)}
                />
              </div>
              <div>
                <label className="text-xs text-muted-foreground">
                  Page count
                </label>
                <Input
                  type="number"
                  min={1}
                  value={editPages}
                  onChange={(e) => setEditPages(e.target.value)}
                />
              </div>
            </div>
            {editError ? (
              <p className="text-xs text-destructive">{editError}</p>
            ) : null}
            <div className="flex justify-end gap-2 pt-2 border-t">
              <Button variant="ghost" onClick={() => setEditItemOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={patchItemMutation.isPending}>
                {patchItemMutation.isPending ? "Saving…" : "Save"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </main>
  );
}
