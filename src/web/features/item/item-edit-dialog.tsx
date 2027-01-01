import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import type { ItemDetailResponse } from "../../../shared/types";
import type { OverrideResetField } from "../../../shared/validation";
import { updateMediaItem, uploadMediaItemPoster } from "@/lib/api";
import { invalidateMediaQueries } from "@/lib/queries";
import { MediaPoster } from "@/components/media-poster";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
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

export function ItemEditDialog({
  open,
  onOpenChange,
  data,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  data: ItemDetailResponse;
}) {
  const { item, upstream } = data;
  const queryClient = useQueryClient();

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

  useEffect(() => {
    if (!open) return;
    setEditError(null);
    setEditTitle(item.title);
    setEditSubtitle(item.subtitle ?? "");
    setEditYear(item.year != null ? String(item.year) : "");
    setEditRuntime(
      item.runtimeMinutes != null ? String(item.runtimeMinutes) : "",
    );
    setEditPages(item.pageCount != null ? String(item.pageCount) : "");
    setEditBaselineEpisodes(
      item.baselineEpisodes != null ? String(item.baselineEpisodes) : "",
    );
    setPendingPosterFile(null);
    setPendingPosterPreview(null);

    const ov = item.overrides;
    if (ov?.localPoster || item.localPoster) {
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
      setEditPosterUrl(upstream.posterUrl ?? "");
    }
  }, [open, item, upstream]);

  const saveOverridesMutation = useMutation({
    mutationFn: async (input: {
      patch: Parameters<typeof updateMediaItem>[1] | null;
      posterFile: File | null;
    }) => {
      if (input.patch) {
        await updateMediaItem(item.id, input.patch);
      }
      if (input.posterFile) {
        await uploadMediaItemPoster(item.id, input.posterFile);
      }
    },
    onSuccess: async () => {
      onOpenChange(false);
      setPendingPosterFile(null);
      setPendingPosterPreview(null);
      await invalidateMediaQueries(queryClient, item.id);
    },
    onError: (err) => {
      setEditError(
        err instanceof Error ? err.message : "Failed to save overrides",
      );
    },
  });

  const resetAllMutation = useMutation({
    mutationFn: () => updateMediaItem(item.id, { resetAll: true }),
    onSuccess: async () => {
      onOpenChange(false);
      setPendingPosterFile(null);
      setPendingPosterPreview(null);
      await invalidateMediaQueries(queryClient, item.id);
    },
    onError: (err) => {
      setEditError(
        err instanceof Error ? err.message : "Failed to reset overrides",
      );
    },
  });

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
    setEditError(null);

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
      onOpenChange(false);
      return;
    }

    saveOverridesMutation.mutate({
      patch: hasPatch ? patch : null,
      posterFile: posterFileToUpload,
    });
  };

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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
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
                          item.overrides?.posterUrl ?? upstream.posterUrl ?? "",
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
                    Cover will be hidden across diary, dashboard, feeds, and Now
                    Playing.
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
                onClick={() => onOpenChange(false)}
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
  );
}
