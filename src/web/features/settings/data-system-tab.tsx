import { useQueryClient } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { Download01Icon, Upload01Icon } from "@hugeicons/core-free-icons";
import { useState, type ChangeEvent } from "react";
import type {
  GameSyncStatusResponse,
  InstanceInfo,
  SpotifyImportSummary,
} from "../../../shared/types";
import { importSpotifyFiles } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export function DataSystemTab({
  instance,
  syncStatus,
}: {
  instance?: InstanceInfo;
  syncStatus?: GameSyncStatusResponse;
}) {
  const queryClient = useQueryClient();
  const [importSummary, setImportSummary] =
    useState<SpotifyImportSummary | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  const handleSpotifyFiles = async (event: ChangeEvent<HTMLInputElement>) => {
    const fileList = event.target.files;
    if (!fileList || fileList.length === 0) return;
    setImportError(null);
    setImportSummary(null);
    setImporting(true);
    try {
      const parsedFiles: unknown[][] = [];
      for (const file of Array.from(fileList)) {
        const text = await file.text();
        const json = JSON.parse(text);
        if (!Array.isArray(json)) {
          throw new Error(`${file.name} is not a JSON array`);
        }
        parsedFiles.push(json);
      }
      const summary = await importSpotifyFiles(parsedFiles);
      setImportSummary(summary);
      await queryClient.invalidateQueries({ queryKey: ["music"] });
      await queryClient.invalidateQueries({ queryKey: ["overview"] });
      await queryClient.invalidateQueries({ queryKey: ["settings"] });
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : "Spotify import failed",
      );
    } finally {
      setImporting(false);
      event.target.value = "";
    }
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Instance Status</CardTitle>
            <CardDescription>
              Self-hosted runtime and database summary
            </CardDescription>
          </div>
          {instance ? (
            <Badge variant="success">v{instance.version} · Healthy</Badge>
          ) : null}
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-border border border-border rounded-[var(--radius)] overflow-hidden">
            <div className="bg-background p-4 space-y-1">
              <p className="text-xs text-muted-foreground">Tracked Titles</p>
              <p className="text-xl font-semibold text-foreground tabular-nums">
                {instance ? instance.mediaItemsCount.toLocaleString() : "—"}
              </p>
            </div>
            <div className="bg-background p-4 space-y-1">
              <p className="text-xs text-muted-foreground">Diary Logs</p>
              <p className="text-xl font-semibold text-foreground tabular-nums">
                {instance
                  ? instance.consumptionLogsCount.toLocaleString()
                  : "—"}
              </p>
            </div>
            <div className="bg-background p-4 space-y-1">
              <p className="text-xs text-muted-foreground">Music Scrobbles</p>
              <p className="text-xl font-semibold text-foreground tabular-nums">
                {instance ? instance.musicListensCount.toLocaleString() : "—"}
              </p>
            </div>
            <div className="bg-background p-4 space-y-1">
              <p className="text-xs text-muted-foreground">Active Tokens</p>
              <p className="text-xl font-semibold text-foreground tabular-nums">
                {instance ? instance.activeTokensCount.toLocaleString() : "—"}
              </p>
            </div>
          </div>

          {syncStatus ? (
            <p className="text-xs text-muted-foreground tabular-nums">
              Background game sync scheduler active · Polls every{" "}
              {syncStatus.intervalMinutes} minutes
            </p>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div>
            <CardTitle>Imports &amp; Backup Export</CardTitle>
            <CardDescription>
              Bring in listening history or download a portable archive
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-[var(--radius)] border border-border bg-background p-4">
            <div className="space-y-1">
              <p className="text-sm font-medium text-foreground">
                Spotify Extended Streaming History
              </p>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Upload one or more{" "}
                <code className="font-mono text-xs">
                  Streaming_History_Audio_*.json
                </code>{" "}
                files. Skips (&lt;30s), podcasts, and ±120s duplicates are
                filtered automatically.
              </p>
            </div>
            <label
              data-slot="button"
              data-variant="outline"
              className={cn(
                buttonVariants({ variant: "outline" }),
                "shrink-0 cursor-pointer",
              )}
            >
              <HugeiconsIcon icon={Upload01Icon} size={15} />
              {importing ? "Importing…" : "Choose JSON Files"}
              <input
                type="file"
                accept=".json,application/json"
                multiple
                disabled={importing}
                onChange={handleSpotifyFiles}
                className="sr-only"
              />
            </label>
          </div>

          {importSummary ? (
            <p className="text-sm font-medium text-[var(--success-foreground)] tabular-nums">
              Imported {importSummary.imported.toLocaleString()} listens (
              {importSummary.skippedDuplicates.toLocaleString()} duplicates,{" "}
              {importSummary.skippedShort.toLocaleString()} skips &lt;30s,{" "}
              {importSummary.skippedNonTrack.toLocaleString()} non-tracks
              ignored).
            </p>
          ) : null}
          {importError ? (
            <p className="text-sm text-destructive" role="alert">
              {importError}
            </p>
          ) : null}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-[var(--radius)] border border-border bg-background p-4">
            <div className="space-y-1">
              <p className="text-sm font-medium text-foreground">
                Full JSON Snapshot
              </p>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Download every media item, consumption log, and music listen as
                a portable JSON archive.
              </p>
            </div>
            <a
              href="/api/export"
              download
              data-slot="button"
              data-variant="outline"
              className={cn(
                buttonVariants({ variant: "outline" }),
                "shrink-0 hover:no-underline",
              )}
            >
              <HugeiconsIcon icon={Download01Icon} size={15} />
              Export JSON
            </a>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
