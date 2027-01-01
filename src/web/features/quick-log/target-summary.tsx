import type { MediaKind } from "../../../shared/types";
import { formatDuration, MEDIA_KIND_SINGULAR } from "@/lib/format";
import { cn } from "@/lib/utils";
import { MediaPoster } from "@/components/media-poster";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ManualSelectedTarget, SelectedTarget } from "./types";

export function ManualEntryForm({
  target,
  onChange,
  onClear,
}: {
  target: ManualSelectedTarget;
  onChange: (next: ManualSelectedTarget) => void;
  onClear: () => void;
}) {
  return (
    <div className="space-y-4 rounded-[var(--radius)] border border-border bg-background p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-muted-foreground">
          Manual {MEDIA_KIND_SINGULAR[target.kind]}
        </span>
        <Button size="sm" variant="ghost" onClick={onClear}>
          Change
        </Button>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="sm:col-span-2 space-y-1.5">
          <label className="block text-sm text-muted-foreground">Title</label>
          <Input
            autoFocus
            required
            value={target.title}
            onChange={(e) => onChange({ ...target, title: e.target.value })}
            placeholder="Title"
          />
        </div>
        <div className="space-y-1.5">
          <label className="block text-sm text-muted-foreground">Year</label>
          <Input
            type="number"
            min={1400}
            max={2200}
            value={target.year}
            onChange={(e) => onChange({ ...target, year: e.target.value })}
            placeholder="2026"
          />
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {target.kind === "movie" ||
        target.kind === "anime" ||
        target.kind === "tv" ? (
          <div className="space-y-1.5">
            <label className="block text-sm text-muted-foreground">
              {target.kind === "movie"
                ? "Runtime (minutes, optional)"
                : "Min / episode (optional)"}
            </label>
            <Input
              type="number"
              min={1}
              value={target.runtimeMinutes}
              onChange={(e) =>
                onChange({ ...target, runtimeMinutes: e.target.value })
              }
              placeholder={
                target.kind === "anime"
                  ? "24"
                  : target.kind === "tv"
                    ? "45"
                    : "120"
              }
            />
          </div>
        ) : null}
        {target.kind === "book" ? (
          <div className="space-y-1.5">
            <label className="block text-sm text-muted-foreground">
              Total pages (optional)
            </label>
            <Input
              type="number"
              min={1}
              value={target.pageCount}
              onChange={(e) =>
                onChange({ ...target, pageCount: e.target.value })
              }
              placeholder="350"
            />
          </div>
        ) : null}
        <div
          className={cn(
            "space-y-1.5",
            target.kind === "movie" ||
              target.kind === "anime" ||
              target.kind === "tv" ||
              target.kind === "book"
              ? ""
              : "sm:col-span-2",
          )}
        >
          <label className="block text-sm text-muted-foreground">
            Poster URL (optional)
          </label>
          <Input
            type="url"
            value={target.posterUrl}
            onChange={(e) => onChange({ ...target, posterUrl: e.target.value })}
            placeholder="https://…"
          />
        </div>
      </div>
    </div>
  );
}

export function SelectedTargetCard({
  selected,
  kind,
  runtimeMinutes,
  pageCount,
  canChange,
  onClear,
}: {
  selected: Exclude<SelectedTarget, { mode: "manual" }>;
  kind: MediaKind;
  runtimeMinutes: number | null;
  pageCount: number | null;
  canChange: boolean;
  onClear: () => void;
}) {
  const posterUrl =
    selected.mode === "existing"
      ? selected.posterUrl
      : selected.candidate.posterUrl;
  const title =
    selected.mode === "existing" ? selected.title : selected.candidate.title;
  const targetKind =
    selected.mode === "existing" ? selected.kind : selected.candidate.kind;
  const year =
    selected.mode === "existing" ? selected.year : selected.candidate.year;

  return (
    <div className="flex items-center gap-3.5 rounded-[var(--radius)] border border-border bg-background p-3">
      <MediaPoster src={posterUrl} alt={title} kind={targetKind} size="sm" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-base font-medium text-foreground">
          {title}
        </p>
        <p className="truncate text-sm text-muted-foreground tabular-nums">
          {MEDIA_KIND_SINGULAR[targetKind]}
          {year ? ` · ${year}` : ""}
          {runtimeMinutes
            ? kind === "anime" || kind === "tv"
              ? ` · ${formatDuration(runtimeMinutes)} / Episode`
              : ` · ${formatDuration(runtimeMinutes)}`
            : ""}
          {pageCount ? ` · ${pageCount} pages` : ""}
        </p>
      </div>
      {canChange ? (
        <Button size="sm" variant="outline" onClick={onClear}>
          Change
        </Button>
      ) : null}
    </div>
  );
}
