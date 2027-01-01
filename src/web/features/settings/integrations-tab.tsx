import { useMutation, useQueryClient } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { LinkSquare02Icon, RefreshIcon } from "@hugeicons/core-free-icons";
import { useState, type FormEvent } from "react";
import type {
  GameSyncStatusResponse,
  ProviderHealthEntry,
  SyncRunResult,
} from "../../../shared/types";
import {
  connectEpic,
  disconnectEpic,
  triggerEpicSync,
  triggerSteamSync,
} from "@/lib/api";
import { formatDuration, formatRelativeTime } from "@/lib/format";
import { invalidateMediaQueries } from "@/lib/queries";
import { cn } from "@/lib/utils";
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
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

const PROVIDER_READY_DESCRIPTIONS: Record<
  ProviderHealthEntry["provider"],
  string
> = {
  tmdb: "Movies & TV shows",
  anilist: "Anime (no key required)",
  igdb: "Games & store artwork",
  openlibrary: "Books (no key required)",
};

const PROVIDER_ENV_VARS: Partial<
  Record<ProviderHealthEntry["provider"], string[]>
> = {
  tmdb: ["TMDB_API_TOKEN"],
  igdb: ["TWITCH_CLIENT_ID", "TWITCH_CLIENT_SECRET"],
};

function formatSyncSummary(r: SyncRunResult): string {
  const parts: string[] = [];
  if (r.sessionsCreated > 0) {
    parts.push(
      `${r.sessionsCreated} new ${r.sessionsCreated === 1 ? "session" : "sessions"}`,
    );
  }
  if (r.sessionsCoalesced > 0) {
    parts.push(
      `${r.sessionsCoalesced} updated ${r.sessionsCoalesced === 1 ? "session" : "sessions"}`,
    );
  }
  if (r.totalDeltaMinutes > 0) {
    parts.push(`+${formatDuration(r.totalDeltaMinutes)}`);
  }
  if (parts.length > 0) {
    return `Synced · ${parts.join(", ")}`;
  }
  if (r.baselineCount > 0) {
    return `Synced · Initialized playtime baseline for ${r.baselineCount} ${r.baselineCount === 1 ? "game" : "games"}`;
  }
  return "Synced · Everything up to date";
}

function ProviderHint({ provider }: { provider: ProviderHealthEntry }) {
  if (provider.configured) {
    return (
      <p className="text-xs text-muted-foreground">
        {PROVIDER_READY_DESCRIPTIONS[provider.provider]}
      </p>
    );
  }

  const envVars = PROVIDER_ENV_VARS[provider.provider];
  if (envVars && envVars.length > 0) {
    return (
      <p className="text-xs text-muted-foreground leading-relaxed">
        Set{" "}
        {envVars.map((envVar, idx) => (
          <span key={envVar}>
            {idx > 0 ? " & " : null}
            <code className="rounded bg-secondary px-1 py-0.5 font-mono text-[11px] text-foreground">
              {envVar}
            </code>
          </span>
        ))}
      </p>
    );
  }

  return (
    <p className="text-xs text-muted-foreground">
      {provider.note || provider.kinds.join(", ")}
    </p>
  );
}

export function IntegrationsTab({
  syncStatus,
  providers,
}: {
  syncStatus?: GameSyncStatusResponse;
  providers: ProviderHealthEntry[];
}) {
  const queryClient = useQueryClient();

  const [epicCode, setEpicCode] = useState("");
  const [epicModalOpen, setEpicModalOpen] = useState(false);
  const [epicModalError, setEpicModalError] = useState<string | null>(null);
  const [confirmDisconnectEpic, setConfirmDisconnectEpic] = useState(false);
  const [steamSyncFeedback, setSteamSyncFeedback] = useState<string | null>(
    null,
  );
  const [epicSyncFeedback, setEpicSyncFeedback] = useState<string | null>(null);

  const steamSyncMutation = useMutation({
    mutationFn: triggerSteamSync,
    onSuccess: async (res) => {
      setSteamSyncFeedback(formatSyncSummary(res.result));
      await queryClient.invalidateQueries({ queryKey: ["sync-status"] });
      await invalidateMediaQueries(queryClient);
    },
    onError: (err) => {
      setSteamSyncFeedback(
        err instanceof Error ? err.message : "Steam sync failed",
      );
    },
  });

  const epicConnectMutation = useMutation({
    mutationFn: () => connectEpic(epicCode.trim()),
    onSuccess: async () => {
      setEpicCode("");
      setEpicModalError(null);
      setEpicModalOpen(false);
      setEpicSyncFeedback("Epic Games connected.");
      await queryClient.invalidateQueries({ queryKey: ["sync-status"] });
    },
    onError: (err) => {
      setEpicModalError(
        err instanceof Error ? err.message : "Failed to connect Epic Games",
      );
    },
  });

  const epicDisconnectMutation = useMutation({
    mutationFn: disconnectEpic,
    onSuccess: async () => {
      setConfirmDisconnectEpic(false);
      setEpicSyncFeedback("Epic Games disconnected.");
      await queryClient.invalidateQueries({ queryKey: ["sync-status"] });
    },
  });

  const epicSyncMutation = useMutation({
    mutationFn: triggerEpicSync,
    onSuccess: async (res) => {
      setEpicSyncFeedback(formatSyncSummary(res.result));
      await queryClient.invalidateQueries({ queryKey: ["sync-status"] });
      await invalidateMediaQueries(queryClient);
    },
    onError: (err) => {
      setEpicSyncFeedback(
        err instanceof Error ? err.message : "Epic sync failed",
      );
    },
  });

  const handleConnectEpicSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!epicCode.trim()) return;
    setEpicModalError(null);
    epicConnectMutation.mutate();
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Game Store Sync</CardTitle>
            <CardDescription>
              Automatic playtime diffing and live presence
            </CardDescription>
          </div>
          {syncStatus ? (
            <Badge variant="outline">
              Polls every {syncStatus.intervalMinutes}m
            </Badge>
          ) : null}
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Steam */}
          <div className="rounded-[var(--radius)] border border-border bg-background p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <h3 className="text-base font-medium text-foreground">Steam</h3>
                {syncStatus?.steam.configured ? (
                  <Badge variant="success">Connected</Badge>
                ) : (
                  <Badge variant="warning">Not configured</Badge>
                )}
              </div>
              <Button
                size="sm"
                variant="outline"
                disabled={
                  !syncStatus?.steam.configured || steamSyncMutation.isPending
                }
                onClick={() => steamSyncMutation.mutate()}
              >
                <HugeiconsIcon
                  icon={RefreshIcon}
                  size={15}
                  className={steamSyncMutation.isPending ? "spin" : undefined}
                />
                {steamSyncMutation.isPending ? "Syncing…" : "Sync Now"}
              </Button>
            </div>

            {syncStatus?.steam.configured ? (
              <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground tabular-nums">
                <span>SteamID: {syncStatus.steam.steamId}</span>
                <span>Tracked games: {syncStatus.steam.trackedGames}</span>
                <span>
                  Last sync: {formatRelativeTime(syncStatus.steam.lastSyncedAt)}
                </span>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground leading-relaxed">
                Set{" "}
                <code className="rounded bg-secondary px-1.5 py-0.5 font-mono text-xs text-foreground">
                  STEAM_API_KEY
                </code>{" "}
                and{" "}
                <code className="rounded bg-secondary px-1.5 py-0.5 font-mono text-xs text-foreground">
                  STEAM_ID
                </code>{" "}
                in your environment to enable automatic Steam playtime diffing
                and live Now Playing.
              </p>
            )}

            {steamSyncFeedback ? (
              <p className="text-sm text-foreground">{steamSyncFeedback}</p>
            ) : null}
            {syncStatus?.steam.lastError ? (
              <p className="text-sm text-destructive">
                Last error: {syncStatus.steam.lastError}
              </p>
            ) : null}
          </div>

          {/* Epic Games */}
          <div className="rounded-[var(--radius)] border border-border bg-background p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <h3 className="text-base font-medium text-foreground">
                  Epic Games
                </h3>
                {syncStatus?.epic.connected ? (
                  <Badge variant="success">Connected</Badge>
                ) : syncStatus?.epic.needsReconnect ? (
                  <Badge variant="destructive">Reconnect needed</Badge>
                ) : (
                  <Badge variant="outline">Not connected</Badge>
                )}
              </div>

              <div className="flex items-center gap-2">
                {syncStatus?.epic.connected ? (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={epicSyncMutation.isPending}
                    onClick={() => epicSyncMutation.mutate()}
                  >
                    <HugeiconsIcon
                      icon={RefreshIcon}
                      size={15}
                      className={
                        epicSyncMutation.isPending ? "spin" : undefined
                      }
                    />
                    {epicSyncMutation.isPending ? "Syncing…" : "Sync Now"}
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="default"
                    onClick={() => {
                      setEpicModalError(null);
                      setEpicCode("");
                      setEpicModalOpen(true);
                    }}
                  >
                    {syncStatus?.epic.needsReconnect
                      ? "Reconnect Epic"
                      : "Connect Epic"}
                  </Button>
                )}
                {syncStatus?.epic.accountId ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={epicDisconnectMutation.isPending}
                    onClick={() => setConfirmDisconnectEpic(true)}
                  >
                    Disconnect
                  </Button>
                ) : null}
              </div>
            </div>

            {syncStatus?.epic.connected ? (
              <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground tabular-nums">
                <span>Account: {syncStatus.epic.accountId}</span>
                <span>Tracked games: {syncStatus.epic.trackedGames}</span>
                <span>
                  Last sync: {formatRelativeTime(syncStatus.epic.lastSyncedAt)}
                </span>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground leading-relaxed">
                {syncStatus?.epic.needsReconnect
                  ? "Your Epic Games session expired. Re-authorize to resume automatic playtime syncing."
                  : "Connect via a 2-step Epic authorization code to track Epic Games library playtime automatically."}
              </p>
            )}

            {epicSyncFeedback ? (
              <p className="text-sm text-foreground">{epicSyncFeedback}</p>
            ) : null}
            {syncStatus?.epic.lastError ? (
              <p className="text-sm text-destructive">
                Last error: {syncStatus.epic.lastError}
              </p>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div>
            <CardTitle>Metadata Providers</CardTitle>
            <CardDescription>
              Upstream search and cover artwork integrations
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {providers.map((p) => (
              <div
                key={p.provider}
                className="flex items-start justify-between gap-3 rounded-[var(--radius)] border border-border bg-background px-4 py-3.5"
              >
                <div className="min-w-0 space-y-1">
                  <p className="text-sm font-medium text-foreground">
                    {p.label}
                  </p>
                  <ProviderHint provider={p} />
                </div>
                <Badge
                  variant={p.configured ? "success" : "warning"}
                  className="shrink-0"
                >
                  {p.configured ? "Ready" : "Missing key"}
                </Badge>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Guided Epic Games Connect Modal */}
      <Dialog
        open={epicModalOpen}
        onOpenChange={(open) => {
          if (!epicConnectMutation.isPending) {
            setEpicModalOpen(open);
            if (!open) setEpicModalError(null);
          }
        }}
      >
        <DialogContent
          title={
            syncStatus?.epic.needsReconnect
              ? "Reconnect Epic Games"
              : "Connect Epic Games"
          }
          description="Two quick steps to enable automatic Epic Games playtime syncing."
        >
          <form onSubmit={handleConnectEpicSubmit} className="space-y-5">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-border bg-secondary text-xs font-semibold text-foreground">
                1
              </span>
              <div className="min-w-0 flex-1 space-y-2.5">
                <div>
                  <p className="text-sm font-medium text-foreground">
                    Authorize with Epic
                  </p>
                  <p className="text-sm text-muted-foreground leading-relaxed mt-0.5">
                    Sign in to your Epic account and copy the{" "}
                    <code className="rounded bg-secondary px-1.5 py-0.5 font-mono text-xs text-foreground">
                      authorizationCode
                    </code>{" "}
                    value from the JSON response.
                  </p>
                </div>
                {syncStatus?.epic.authorizeUrl ? (
                  <a
                    href={syncStatus.epic.authorizeUrl}
                    target="_blank"
                    rel="noreferrer"
                    data-slot="button"
                    data-variant="outline"
                    className={cn(
                      buttonVariants({ variant: "outline", size: "sm" }),
                      "hover:no-underline",
                    )}
                  >
                    <HugeiconsIcon icon={LinkSquare02Icon} size={14} />
                    Open Epic Login
                  </a>
                ) : null}
              </div>
            </div>

            <div className="flex items-start gap-3">
              <span className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-border bg-secondary text-xs font-semibold text-foreground">
                2
              </span>
              <div className="min-w-0 flex-1 space-y-2">
                <label
                  htmlFor="epic-auth-code"
                  className="block text-sm font-medium text-foreground"
                >
                  Paste authorization code
                </label>
                <Input
                  id="epic-auth-code"
                  autoFocus
                  value={epicCode}
                  onChange={(e) => setEpicCode(e.target.value)}
                  placeholder="Paste authorizationCode…"
                />
              </div>
            </div>

            {epicModalError ? (
              <p className="text-sm text-destructive" role="alert">
                {epicModalError}
              </p>
            ) : null}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={epicConnectMutation.isPending}
                onClick={() => setEpicModalOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="default"
                disabled={!epicCode.trim() || epicConnectMutation.isPending}
              >
                {epicConnectMutation.isPending ? "Connecting…" : "Connect"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Disconnect Epic Games Confirmation */}
      <AlertDialog
        open={confirmDisconnectEpic}
        onOpenChange={(open) => {
          if (!open && !epicDisconnectMutation.isPending) {
            setConfirmDisconnectEpic(false);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disconnect Epic Games?</AlertDialogTitle>
            <AlertDialogDescription>
              Automatic Epic Games playtime syncing will stop until you
              reconnect. Existing diary entries will not be removed.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={epicDisconnectMutation.isPending}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={epicDisconnectMutation.isPending}
              onClick={() => epicDisconnectMutation.mutate()}
            >
              {epicDisconnectMutation.isPending
                ? "Disconnecting…"
                : "Disconnect"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
