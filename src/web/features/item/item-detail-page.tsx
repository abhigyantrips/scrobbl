import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useCanGoBack, useRouter } from "@tanstack/react-router";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Add01Icon,
  Delete02Icon,
  Edit02Icon,
  MoreHorizontalIcon,
  StarIcon,
  ViewIcon,
  ViewOffIcon,
} from "@hugeicons/core-free-icons";
import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import type { ConsumptionLog } from "../../../shared/types";
import type { OverrideResetField } from "../../../shared/validation";
import {
  deleteLog,
  fetchItemDetail,
  updateMediaItem,
  uploadMediaItemPoster,
} from "@/lib/api";
import {
  formatDiaryDayHeading,
  formatDuration,
  formatLogUnit,
  formatSourceLabel,
  MEDIA_KIND_COLORS,
  MEDIA_KIND_SINGULAR,
} from "@/lib/format";
import { usePreviousRoute } from "@/lib/nav-history";
import { invalidateMediaQueries } from "@/lib/queries";
import { useQuickLog } from "@/lib/quick-log-context";
import { Empty } from "@/components/empty";
import { MediaPoster } from "@/components/media-poster";
import { BackButton, PageLink } from "@/components/page-link";
import { ItemDetailSkeleton } from "@/components/page-skeletons";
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
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

type CoverMode = "default" | "url" | "upload" | "hide";

const MAX_POSTER_UPLOAD_BYTES = 5 * 1024 * 1024;
const ACCEPTED_POSTER_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/avif",
];

function FieldLabel({
  label,
  isCustom,
  onReset,
}: {
  label: string;
  isCustom: boolean;
  onReset?: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2 mb-1.5">
      <div className="flex items-center gap-2">
        <span className="text-sm text-muted-foreground">{label}</span>
        {isCustom ? (
          <span className="rounded-md bg-secondary px-1.5 py-0.5 text-xs font-medium text-secondary-foreground leading-none">
            Custom
          </span>
        ) : null}
      </div>
      {isCustom && onReset ? (
        <button
          type="button"
          onClick={onReset}
          className="text-sm text-muted-foreground hover:text-foreground underline underline-offset-2 cursor-pointer"
        >
          Reset
        </button>
      ) : null}
    </div>
  );
}

function HistoryRowMenu({
  onEdit,
  onDelete,
}: {
  onEdit: () => void;
  onDelete: () => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            size="icon-sm"
            variant="ghost"
            className="h-7 w-7 text-muted-foreground opacity-75 sm:opacity-45 sm:group-hover:opacity-100 focus-visible:opacity-100 data-[popup-open]:opacity-100 transition-opacity"
            title="Entry actions"
            aria-label="Entry actions"
          />
        }
      >
        <HugeiconsIcon icon={MoreHorizontalIcon} size={15} />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-36 p-1.5 gap-0.5">
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            onEdit();
          }}
          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm text-foreground transition-colors hover:bg-secondary cursor-pointer"
        >
          <HugeiconsIcon
            icon={Edit02Icon}
            size={14}
            className="text-muted-foreground"
          />
          <span>Edit</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            onDelete();
          }}
          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm text-destructive transition-colors hover:bg-destructive/10 cursor-pointer"
        >
          <HugeiconsIcon icon={Delete02Icon} size={14} />
          <span>Delete</span>
        </button>
      </PopoverContent>
    </Popover>
  );
}

export function ItemDetailPage({ itemId }: { itemId: string }) {
  const { openQuickLog } = useQuickLog();
  const queryClient = useQueryClient();
  const router = useRouter();
  const canGoBack = useCanGoBack();
  const previousRoute = usePreviousRoute();
  const [logToDelete, setLogToDelete] = useState<ConsumptionLog | null>(null);
  const [editItemOpen, setEditItemOpen] = useState(false);

  const [editTitle, setEditTitle] = useState("");
  const [editSubtitle, setEditSubtitle] = useState("");
  const [editYear, setEditYear] = useState("");
  const [coverMode, setCoverMode] = useState<CoverMode>("default");
  const [editPosterUrl, setEditPosterUrl] = useState("");
  const [pendingPosterFile, setPendingPosterFile] = useState<File | null>(null);
  const [pendingPosterPreview, setPendingPosterPreview] = useState<
    string | null
  >(null);
  const [editRuntime, setEditRuntime] = useState("");
  const [editPages, setEditPages] = useState("");
  const [editBaselineEpisodes, setEditBaselineEpisodes] = useState("");
  const [editError, setEditError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ["item", itemId],
    queryFn: () => fetchItemDetail(itemId),
  });

  const deleteMutation = useMutation({
    mutationFn: (logId: string) => deleteLog(logId),
    onSuccess: async () => {
      setLogToDelete(null);
      await invalidateMediaQueries(queryClient, itemId);
    },
  });

  const toggleIgnoreMutation = useMutation({
    mutationFn: (ignored: boolean) => updateMediaItem(itemId, { ignored }),
    onSuccess: async () => {
      await invalidateMediaQueries(queryClient, itemId);
    },
  });

  const saveOverridesMutation = useMutation({
    mutationFn: async (input: {
      patch: Parameters<typeof updateMediaItem>[1] | null;
      posterFile: File | null;
    }) => {
      if (input.patch) {
        await updateMediaItem(itemId, input.patch);
      }
      if (input.posterFile) {
        await uploadMediaItemPoster(itemId, input.posterFile);
      }
    },
    onSuccess: async () => {
      setEditItemOpen(false);
      setPendingPosterFile(null);
      setPendingPosterPreview(null);
      await invalidateMediaQueries(queryClient, itemId);
    },
    onError: (err) => {
      setEditError(
        err instanceof Error ? err.message : "Failed to save overrides",
      );
    },
  });

  const resetAllMutation = useMutation({
    mutationFn: () => updateMediaItem(itemId, { resetAll: true }),
    onSuccess: async () => {
      setEditItemOpen(false);
      setPendingPosterFile(null);
      setPendingPosterPreview(null);
      await invalidateMediaQueries(queryClient, itemId);
    },
    onError: (err) => {
      setEditError(
        err instanceof Error ? err.message : "Failed to reset overrides",
      );
    },
  });

  const openMetadataModal = () => {
    if (!data) return;
    setEditError(null);
    setEditTitle(data.item.title);
    setEditSubtitle(data.item.subtitle ?? "");
    setEditYear(data.item.year != null ? String(data.item.year) : "");
    setEditRuntime(
      data.item.runtimeMinutes != null ? String(data.item.runtimeMinutes) : "",
    );
    setEditPages(
      data.item.pageCount != null ? String(data.item.pageCount) : "",
    );
    setEditBaselineEpisodes(
      data.item.baselineEpisodes != null
        ? String(data.item.baselineEpisodes)
        : "",
    );
    setPendingPosterFile(null);
    setPendingPosterPreview(null);

    const ov = data.item.overrides;
    if (ov?.localPoster || data.item.localPoster) {
      setCoverMode("upload");
      setEditPosterUrl("");
    } else if (ov && "posterUrl" in ov) {
      if (ov.posterUrl === null) {
        setCoverMode("hide");
        setEditPosterUrl("");
      } else {
        setCoverMode("url");
        setEditPosterUrl(ov.posterUrl ?? "");
      }
    } else {
      setCoverMode("default");
      setEditPosterUrl(data.upstream.posterUrl ?? "");
    }
    setEditItemOpen(true);
  };

  const handlePosterFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    if (!file) return;
    if (!ACCEPTED_POSTER_TYPES.includes(file.type)) {
      setEditError("Please choose a PNG, JPEG, WebP, GIF, or AVIF image.");
      return;
    }
    if (file.size > MAX_POSTER_UPLOAD_BYTES) {
      setEditError("Image must be 5 MB or smaller.");
      return;
    }
    setEditError(null);
    setPendingPosterFile(file);
    setCoverMode("upload");
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setPendingPosterPreview(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveMetadata = (event: FormEvent) => {
    event.preventDefault();
    if (!data) return;
    setEditError(null);

    const { item, upstream } = data;
    const trimmedTitle = editTitle.trim();
    if (!trimmedTitle) {
      setEditError("Title is required.");
      return;
    }

    const parsedSubtitle = editSubtitle.trim() || null;
    const parsedYear = editYear.trim() ? Number.parseInt(editYear, 10) : null;
    const parsedRuntime = editRuntime.trim()
      ? Number.parseInt(editRuntime, 10)
      : null;
    const parsedPages = editPages.trim()
      ? Number.parseInt(editPages, 10)
      : null;
    const parsedBaselineEpisodes = editBaselineEpisodes.trim()
      ? Number.parseInt(editBaselineEpisodes, 10)
      : null;

    if (coverMode === "url" && !editPosterUrl.trim()) {
      setEditError("Enter an image URL or choose Hide / Default.");
      return;
    }
    if (coverMode === "upload" && !pendingPosterFile && !item.localPoster) {
      setEditError("Choose an image file to upload.");
      return;
    }

    const patch: Parameters<typeof updateMediaItem>[1] = {};
    const resetFields: OverrideResetField[] = [];

    if (trimmedTitle === upstream.title) {
      if (item.overrides?.title !== undefined) resetFields.push("title");
    } else {
      patch.title = trimmedTitle;
    }

    if (parsedSubtitle === upstream.subtitle) {
      if (item.overrides && "subtitle" in item.overrides) {
        resetFields.push("subtitle");
      }
    } else {
      patch.subtitle = parsedSubtitle;
    }

    if (parsedYear === upstream.year) {
      if (item.overrides && "year" in item.overrides) {
        resetFields.push("year");
      }
    } else {
      patch.year = parsedYear;
    }

    if (
      item.kind === "movie" ||
      item.kind === "tv" ||
      item.kind === "anime"
    ) {
      if (parsedRuntime === upstream.runtimeMinutes) {
        if (item.overrides && "runtimeMinutes" in item.overrides) {
          resetFields.push("runtimeMinutes");
        }
      } else {
        patch.runtimeMinutes = parsedRuntime;
      }
    }

    if (item.kind === "book") {
      if (parsedPages === upstream.pageCount) {
        if (item.overrides && "pageCount" in item.overrides) {
          resetFields.push("pageCount");
        }
      } else {
        patch.pageCount = parsedPages;
      }
    }

    if (item.kind === "anime" || item.kind === "tv") {
      if (parsedBaselineEpisodes !== item.baselineEpisodes) {
        patch.baselineEpisodes = parsedBaselineEpisodes;
      } else if (
        parsedBaselineEpisodes === null &&
        (item.baselineSeason != null || item.baselineEpisode != null)
      ) {
        patch.baselineEpisodes = null;
      }
    }

    let posterFileToUpload: File | null = null;
    if (coverMode === "default") {
      if (
        item.localPoster ||
        (item.overrides &&
          ("posterUrl" in item.overrides || "localPoster" in item.overrides))
      ) {
        resetFields.push("poster");
      }
    } else if (coverMode === "hide") {
      patch.posterUrl = null;
    } else if (coverMode === "url") {
      patch.posterUrl = editPosterUrl.trim();
    } else if (coverMode === "upload") {
      posterFileToUpload = pendingPosterFile;
    }

    if (resetFields.length > 0) {
      patch.resetFields = resetFields;
    }

    const hasPatch = Object.keys(patch).length > 0;
    if (!hasPatch && !posterFileToUpload) {
      setEditItemOpen(false);
      return;
    }

    saveOverridesMutation.mutate({
      patch: hasPatch ? patch : null,
      posterFile: posterFileToUpload,
    });
  };

  const backControl = canGoBack ? (
    <BackButton onClick={() => router.history.back()}>
      {previousRoute ? `Back to ${previousRoute.label}` : "Back"}
    </BackButton>
  ) : (
    <PageLink to="/diary" variant="back">
      Back to Diary
    </PageLink>
  );

  if (isLoading) {
    return <ItemDetailSkeleton />;
  }

  if (error || !data) {
    return (
      <main className="page-shell space-y-4">
        {backControl}
        <div className="error-banner" role="alert">
          {error instanceof Error ? error.message : "Item not found"}
        </div>
      </main>
    );
  }

  const { item, upstream, totals, storeLifetime, episodeLifetime, logs } = data;
  const hasAnyOverrides = Boolean(
    item.overrides && Object.keys(item.overrides).length > 0,
  );

  const previewPosterSrc = (() => {
    switch (coverMode) {
      case "default":
        return upstream.posterUrl;
      case "hide":
        return null;
      case "url":
        return editPosterUrl.trim() || null;
      case "upload":
        return pendingPosterPreview ?? (item.localPoster ? item.posterUrl : null);
    }
  })();

  const isTitleCustom = editTitle.trim() !== upstream.title;
  const isSubtitleCustom = (editSubtitle.trim() || null) !== upstream.subtitle;
  const isYearCustom =
    (editYear.trim() ? Number.parseInt(editYear, 10) : null) !== upstream.year;
  const isRuntimeCustom =
    (editRuntime.trim() ? Number.parseInt(editRuntime, 10) : null) !==
    upstream.runtimeMinutes;
  const isPagesCustom =
    (editPages.trim() ? Number.parseInt(editPages, 10) : null) !==
    upstream.pageCount;
  const isCoverCustom = coverMode !== "default";
  const isSavingOverrides =
    saveOverridesMutation.isPending || resetAllMutation.isPending;

  const headlineMetric = (() => {
    switch (item.kind) {
      case "game":
        return `${formatDuration(totals.totalMinutes)} logged across ${totals.logCount} ${totals.logCount === 1 ? "Session" : "Sessions"}`;
      case "movie":
        return `${totals.logCount} ${totals.logCount === 1 ? "log" : "logs"}${totals.totalMinutes > 0 ? ` · ${formatDuration(totals.totalMinutes)} watched` : ""}`;
      case "tv":
      case "anime":
        return `${totals.totalEpisodes} ${totals.totalEpisodes === 1 ? "Episode" : "Episodes"} logged across ${totals.logCount} ${totals.logCount === 1 ? "entry" : "entries"}${totals.totalMinutes > 0 ? ` · ${formatDuration(totals.totalMinutes)} watched` : ""}`;
      case "book":
        return `${totals.totalPages.toLocaleString()} pages logged across ${totals.logCount} ${totals.logCount === 1 ? "Session" : "Sessions"}`;
    }
  })();

  return (
    <main className="page-shell space-y-6">
      {backControl}

      {/* Hero Header */}
      <Card className="[--card-spacing:24px]">
        <div className="flex flex-col sm:flex-row gap-6">
          <MediaPoster
            src={item.posterUrl}
            alt={item.title}
            kind={item.kind}
            size="lg"
          />

          <div className="min-w-0 flex-1 space-y-4">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge className={MEDIA_KIND_COLORS[item.kind].badge}>
                  {MEDIA_KIND_SINGULAR[item.kind]}
                </Badge>
                {item.ignored ? (
                  <Badge variant="secondary">
                    <HugeiconsIcon icon={ViewOffIcon} size={13} />
                    Ignored
                  </Badge>
                ) : null}
                {item.year ? (
                  <span className="text-sm text-muted-foreground tabular-nums">
                    {item.year}
                  </span>
                ) : null}
                {item.runtimeMinutes ? (
                  <span className="text-sm text-muted-foreground tabular-nums">
                    ·{" "}
                    {item.kind === "anime" || item.kind === "tv"
                      ? `${formatDuration(item.runtimeMinutes)} / Episode`
                      : formatDuration(item.runtimeMinutes)}
                  </span>
                ) : null}
                {item.pageCount ? (
                  <span className="text-sm text-muted-foreground tabular-nums">
                    · {item.pageCount} pages
                  </span>
                ) : null}
              </div>

              <h1>{item.title}</h1>
              {item.subtitle ? (
                <p className="text-sm text-muted-foreground">{item.subtitle}</p>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2.5 text-sm">
              <span className="font-medium text-foreground tabular-nums">
                {headlineMetric}
              </span>
              {totals.averageRating != null ? (
                <Badge
                  variant="outline"
                  className="text-amber-600 dark:text-amber-400"
                >
                  <HugeiconsIcon icon={StarIcon} size={13} />
                  {totals.averageRating} avg
                </Badge>
              ) : null}
            </div>

            {storeLifetime.length > 0 || episodeLifetime ? (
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
                {episodeLifetime?.totalEpisodes != null ? (
                  <Badge variant="secondary">
                    Lifetime: {episodeLifetime.totalEpisodes.toLocaleString()}{" "}
                    {episodeLifetime.totalEpisodes === 1
                      ? "Episode"
                      : "Episodes"}
                    {episodeLifetime.estimatedMinutes != null
                      ? ` (~${formatDuration(episodeLifetime.estimatedMinutes)})`
                      : ""}
                  </Badge>
                ) : null}
                {episodeLifetime ? (
                  <Badge variant="outline">
                    {item.kind === "tv" &&
                    episodeLifetime.baselineSeason != null &&
                    episodeLifetime.baselineEpisode != null
                      ? `Baseline: before S${String(episodeLifetime.baselineSeason).padStart(2, "0")} E${String(episodeLifetime.baselineEpisode + 1).padStart(2, "0")}${episodeLifetime.baselineEpisodes != null ? ` (${episodeLifetime.baselineEpisodes.toLocaleString()} Episodes)` : ""}`
                      : episodeLifetime.baselineEpisodes != null
                        ? item.kind === "anime"
                          ? `Baseline: Ep 1–${episodeLifetime.baselineEpisodes.toLocaleString()}`
                          : `Baseline: ${episodeLifetime.baselineEpisodes.toLocaleString()} prior Episodes`
                        : "Baseline set"}
                  </Badge>
                ) : null}
              </div>
            ) : null}

            <div className="flex flex-wrap gap-2.5 pt-1">
              <Button
                variant="default"
                onClick={() => openQuickLog({ presetItem: item })}
              >
                <HugeiconsIcon icon={Add01Icon} size={16} />
                Log Another
              </Button>
              <Button variant="outline" onClick={openMetadataModal}>
                <HugeiconsIcon icon={Edit02Icon} size={15} />
                Edit Metadata
              </Button>
              <Button
                variant="outline"
                disabled={toggleIgnoreMutation.isPending}
                onClick={() => toggleIgnoreMutation.mutate(!item.ignored)}
              >
                <HugeiconsIcon
                  icon={item.ignored ? ViewIcon : ViewOffIcon}
                  size={15}
                />
                {toggleIgnoreMutation.isPending
                  ? "Saving…"
                  : item.ignored
                    ? "Un-Ignore"
                    : "Ignore"}
              </Button>
            </div>
          </div>
        </div>
      </Card>

      {/* Session / Log History */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle>History ({logs.length})</CardTitle>
            <CardDescription>All logged sessions for this title</CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          {logs.length === 0 ? (
            <Empty text="No entries logged yet for this title." />
          ) : (
            <ul className="divide-y divide-border">
              {logs.map((log) => {
                const sourceLabel = formatSourceLabel(log.source);
                return (
                  <li
                    key={log.id}
                    className="group py-4 first:pt-0 last:pb-0 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium text-muted-foreground tabular-nums">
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
                            <HugeiconsIcon icon={StarIcon} size={13} />
                            {log.rating}
                          </Badge>
                        ) : null}
                        {sourceLabel ? (
                          <Badge variant="outline">{sourceLabel}</Badge>
                        ) : null}
                      </div>

                      <HistoryRowMenu
                        onEdit={() =>
                          openQuickLog({ editLog: { ...log, item } })
                        }
                        onDelete={() => setLogToDelete(log)}
                      />
                    </div>

                    {log.tags.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {log.tags.map((tag) => (
                          <Link
                            key={tag}
                            to="/diary"
                            search={{ kind: item.kind, tag }}
                            className="rounded-md bg-secondary px-2 py-0.5 text-xs text-secondary-foreground hover:bg-[var(--control-hover)] transition-colors hover:no-underline"
                          >
                            #{tag}
                          </Link>
                        ))}
                      </div>
                    ) : null}

                    {log.note ? (
                      <div className="rounded-lg border border-border/75 bg-background px-3.5 py-2.5">
                        <p className="text-sm text-foreground/90 whitespace-pre-wrap leading-relaxed">
                          {log.note}
                        </p>
                      </div>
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
          description="Overrides are preserved across upstream syncs and apply everywhere on Scrobbl."
        >
          <form onSubmit={handleSaveMetadata} className="space-y-5">
            {/* Cover Override Section */}
            <div className="space-y-2.5">
              <FieldLabel
                label="Cover"
                isCustom={isCoverCustom}
                onReset={() => {
                  setCoverMode("default");
                  setPendingPosterFile(null);
                  setPendingPosterPreview(null);
                  setEditPosterUrl(upstream.posterUrl ?? "");
                }}
              />
              <div className="flex items-start gap-4">
                <MediaPoster
                  src={previewPosterSrc}
                  alt={editTitle.trim() || item.title}
                  kind={item.kind}
                  size="md"
                />
                <div className="min-w-0 flex-1 space-y-3">
                  <Tabs
                    value={coverMode}
                    onValueChange={(mode) => {
                      if (
                        mode === "default" ||
                        mode === "url" ||
                        mode === "upload" ||
                        mode === "hide"
                      ) {
                        setEditError(null);
                        setCoverMode(mode);
                        if (mode === "url" && !editPosterUrl) {
                          setEditPosterUrl(
                            item.overrides?.posterUrl ??
                              upstream.posterUrl ??
                              "",
                          );
                        }
                      }
                    }}
                  >
                    <TabsList>
                      <TabsTrigger value="default">Default</TabsTrigger>
                      <TabsTrigger value="url">URL</TabsTrigger>
                      <TabsTrigger value="upload">Upload</TabsTrigger>
                      <TabsTrigger value="hide">Hide</TabsTrigger>
                    </TabsList>
                  </Tabs>

                  {coverMode === "default" ? (
                    <p className="text-sm text-muted-foreground">
                      {upstream.posterUrl
                        ? "Using the upstream provider cover."
                        : "Upstream has no cover for this item."}
                    </p>
                  ) : null}

                  {coverMode === "url" ? (
                    <Input
                      type="url"
                      value={editPosterUrl}
                      onChange={(e) => setEditPosterUrl(e.target.value)}
                      placeholder="https://…"
                    />
                  ) : null}

                  {coverMode === "upload" ? (
                    <div className="space-y-2">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept={ACCEPTED_POSTER_TYPES.join(",")}
                        onChange={handlePosterFileChange}
                        className="hidden"
                      />
                      <div className="flex flex-wrap items-center gap-2.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => fileInputRef.current?.click()}
                        >
                          {pendingPosterFile || item.localPoster
                            ? "Replace Image"
                            : "Choose Image"}
                        </Button>
                        <span className="text-sm text-muted-foreground truncate max-w-52">
                          {pendingPosterFile
                            ? pendingPosterFile.name
                            : item.localPoster
                              ? "Stored locally on server"
                              : "PNG, JPG, WebP, GIF, AVIF (max 5 MB)"}
                        </span>
                      </div>
                    </div>
                  ) : null}

                  {coverMode === "hide" ? (
                    <p className="text-sm text-muted-foreground">
                      Cover will be hidden across diary, dashboard, feeds, and
                      Now Playing.
                    </p>
                  ) : null}
                </div>
              </div>
            </div>

            <div>
              <FieldLabel
                label="Title"
                isCustom={isTitleCustom}
                onReset={() => setEditTitle(upstream.title)}
              />
              <Input
                required
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <FieldLabel
                  label="Subtitle / Author"
                  isCustom={isSubtitleCustom}
                  onReset={() => setEditSubtitle(upstream.subtitle ?? "")}
                />
                <Input
                  value={editSubtitle}
                  onChange={(e) => setEditSubtitle(e.target.value)}
                />
              </div>
              <div>
                <FieldLabel
                  label="Year"
                  isCustom={isYearCustom}
                  onReset={() =>
                    setEditYear(
                      upstream.year != null ? String(upstream.year) : "",
                    )
                  }
                />
                <Input
                  type="number"
                  min={1400}
                  max={2200}
                  value={editYear}
                  onChange={(e) => setEditYear(e.target.value)}
                />
              </div>
            </div>

            {item.kind === "movie" ||
            item.kind === "tv" ||
            item.kind === "anime" ||
            item.kind === "book" ? (
              <div
                className={
                  item.kind === "tv" || item.kind === "anime"
                    ? "grid grid-cols-1 sm:grid-cols-2 gap-3"
                    : undefined
                }
              >
                {item.kind === "movie" ||
                item.kind === "tv" ||
                item.kind === "anime" ? (
                  <div>
                    <FieldLabel
                      label={
                        item.kind === "anime" || item.kind === "tv"
                          ? "Episode runtime (minutes)"
                          : "Runtime (minutes)"
                      }
                      isCustom={isRuntimeCustom}
                      onReset={() =>
                        setEditRuntime(
                          upstream.runtimeMinutes != null
                            ? String(upstream.runtimeMinutes)
                            : "",
                        )
                      }
                    />
                    <Input
                      type="number"
                      min={1}
                      value={editRuntime}
                      onChange={(e) => setEditRuntime(e.target.value)}
                    />
                  </div>
                ) : null}
                {item.kind === "anime" || item.kind === "tv" ? (
                  <div>
                    <FieldLabel
                      label="Baseline episodes"
                      isCustom={
                        editBaselineEpisodes.trim() !== "" ||
                        item.baselineSeason != null
                      }
                      onReset={() => setEditBaselineEpisodes("")}
                    />
                    <Input
                      type="number"
                      min={1}
                      value={editBaselineEpisodes}
                      onChange={(e) => setEditBaselineEpisodes(e.target.value)}
                      placeholder="None"
                    />
                  </div>
                ) : null}
                {item.kind === "book" ? (
                  <div>
                    <FieldLabel
                      label="Page count"
                      isCustom={isPagesCustom}
                      onReset={() =>
                        setEditPages(
                          upstream.pageCount != null
                            ? String(upstream.pageCount)
                            : "",
                        )
                      }
                    />
                    <Input
                      type="number"
                      min={1}
                      value={editPages}
                      onChange={(e) => setEditPages(e.target.value)}
                    />
                  </div>
                ) : null}
              </div>
            ) : null}

            {editError ? (
              <p className="text-sm text-destructive" role="alert">
                {editError}
              </p>
            ) : null}

            <DialogFooter className="sm:justify-between">
              <div>
                {hasAnyOverrides ? (
                  <Button
                    type="button"
                    variant="destructive"
                    disabled={isSavingOverrides}
                    onClick={() => resetAllMutation.mutate()}
                  >
                    Reset All
                  </Button>
                ) : null}
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setEditItemOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="default"
                  disabled={isSavingOverrides}
                >
                  {saveOverridesMutation.isPending ? "Saving…" : "Save"}
                </Button>
              </div>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Entry Confirmation */}
      <AlertDialog
        open={Boolean(logToDelete)}
        onOpenChange={(open) => {
          if (!open && !deleteMutation.isPending) setLogToDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete log entry?</AlertDialogTitle>
            <AlertDialogDescription>
              {logToDelete ? (
                <>
                  Remove {formatLogUnit(logToDelete)} logged on{" "}
                  {formatDiaryDayHeading(logToDelete.loggedDate)}? This cannot
                  be undone.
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
                if (logToDelete) {
                  deleteMutation.mutate(logToDelete.id);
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
