import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Copy01Icon,
  Download01Icon,
  Key01Icon,
  LinkSquare02Icon,
  RefreshIcon,
  Tick02Icon,
  Upload01Icon,
} from "@hugeicons/core-free-icons";
import {
  useEffect,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import type {
  SpotifyImportSummary,
  SyncRunResult,
  TokenScope,
} from "../../../shared/types";
import {
  connectEpic,
  createToken,
  disconnectEpic,
  fetchSettings,
  fetchSyncStatus,
  fetchTokens,
  importSpotifyFiles,
  revokeToken,
  triggerEpicSync,
  triggerSteamSync,
  updateSettings,
} from "@/lib/api";
import { formatRelativeTime } from "@/lib/format";
import { invalidateMediaQueries } from "@/lib/queries";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";

function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <Button size="xs" variant="outline" onClick={handleCopy}>
      <HugeiconsIcon icon={copied ? Tick02Icon : Copy01Icon} size={13} />
      {copied ? "Copied" : label}
    </Button>
  );
}

export function SettingsPage() {
  const queryClient = useQueryClient();
  const origin =
    typeof window !== "undefined"
      ? window.location.origin
      : "https://consume.abhi.now";

  const settingsQuery = useQuery({
    queryKey: ["settings"],
    queryFn: fetchSettings,
  });
  const tokensQuery = useQuery({
    queryKey: ["tokens"],
    queryFn: fetchTokens,
  });
  const syncQuery = useQuery({
    queryKey: ["sync-status"],
    queryFn: fetchSyncStatus,
  });

  // Profile form state
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [bio, setBio] = useState("");
  const [timezone, setTimezone] = useState("Asia/Kolkata");
  const [profileMessage, setProfileMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!settingsQuery.data) return;
    setDisplayName(settingsQuery.data.profile.displayName);
    setUsername(settingsQuery.data.profile.username);
    setBio(settingsQuery.data.profile.bio);
    setTimezone(settingsQuery.data.profile.timezone);
  }, [settingsQuery.data]);

  const saveProfile = useMutation({
    mutationFn: () =>
      updateSettings({
        displayName: displayName.trim(),
        username: username.trim(),
        bio: bio.trim(),
        timezone: timezone.trim(),
      }),
    onSuccess: async () => {
      setProfileMessage("Profile saved.");
      await queryClient.invalidateQueries({ queryKey: ["settings"] });
      await queryClient.invalidateQueries({ queryKey: ["overview"] });
    },
    onError: (err) => {
      setProfileMessage(
        err instanceof Error ? err.message : "Failed to save profile",
      );
    },
  });

  // Tokens state
  const [tokenLabel, setTokenLabel] = useState("");
  const [tokenScope, setTokenScope] = useState<TokenScope>("read");
  const [revealedToken, setRevealedToken] = useState<{
    label: string;
    scope: TokenScope;
    rawToken: string;
  } | null>(null);

  const createTokenMutation = useMutation({
    mutationFn: () =>
      createToken({ label: tokenLabel.trim(), scope: tokenScope }),
    onSuccess: async (res) => {
      setTokenLabel("");
      setRevealedToken({
        label: res.token.label,
        scope: res.token.scope,
        rawToken: res.rawToken,
      });
      await queryClient.invalidateQueries({ queryKey: ["tokens"] });
    },
  });

  const revokeTokenMutation = useMutation({
    mutationFn: (id: string) => revokeToken(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["tokens"] });
    },
  });

  // Game Sync state
  const [epicCode, setEpicCode] = useState("");
  const [steamSyncFeedback, setSteamSyncFeedback] = useState<string | null>(
    null,
  );
  const [epicSyncFeedback, setEpicSyncFeedback] = useState<string | null>(null);

  const formatSyncResult = (r: SyncRunResult) =>
    `Synced (${r.baselineCount} baselined, ${r.sessionsCreated} new, ${r.sessionsCoalesced} coalesced, +${r.totalDeltaMinutes}m).`;

  const steamSyncMutation = useMutation({
    mutationFn: triggerSteamSync,
    onSuccess: async (res) => {
      setSteamSyncFeedback(formatSyncResult(res.result));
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
      setEpicSyncFeedback("Epic Games connected.");
      await queryClient.invalidateQueries({ queryKey: ["sync-status"] });
    },
    onError: (err) => {
      setEpicSyncFeedback(
        err instanceof Error ? err.message : "Failed to connect Epic Games",
      );
    },
  });

  const epicDisconnectMutation = useMutation({
    mutationFn: disconnectEpic,
    onSuccess: async () => {
      setEpicSyncFeedback("Epic Games disconnected.");
      await queryClient.invalidateQueries({ queryKey: ["sync-status"] });
    },
  });

  const epicSyncMutation = useMutation({
    mutationFn: triggerEpicSync,
    onSuccess: async (res) => {
      setEpicSyncFeedback(formatSyncResult(res.result));
      await queryClient.invalidateQueries({ queryKey: ["sync-status"] });
      await invalidateMediaQueries(queryClient);
    },
    onError: (err) => {
      setEpicSyncFeedback(
        err instanceof Error ? err.message : "Epic sync failed",
      );
    },
  });

  // Spotify Import state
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
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : "Spotify import failed",
      );
    } finally {
      setImporting(false);
      event.target.value = "";
    }
  };

  const handleCreateToken = (event: FormEvent) => {
    event.preventDefault();
    if (!tokenLabel.trim()) return;
    createTokenMutation.mutate();
  };

  const handleSaveProfile = (event: FormEvent) => {
    event.preventDefault();
    setProfileMessage(null);
    saveProfile.mutate();
  };

  const readSnippet = `curl -H "Authorization: Bearer <READ_TOKEN>" \\
  "${origin}/api/v1/overview?range=30d"`;

  const scrobbleEndpoint = `${origin}/apis/listenbrainz`;

  return (
    <main className="mx-auto max-w-6xl px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      <div>
        <h1 className="font-serif text-2xl font-medium tracking-tight">
          Settings
        </h1>
        <p className="text-sm text-muted-foreground">
          Tokens, automatic game store sync, historical imports, and profile.
        </p>
      </div>

      {/* 1. Game Store Sync (Steam & Epic Games) */}
      <Card>
        <CardHeader>
          <CardTitle>Game Store Sync</CardTitle>
          {syncQuery.data ? (
            <span className="text-xs text-muted-foreground tabular-nums">
              Polls every {syncQuery.data.intervalMinutes}m
            </span>
          ) : null}
        </CardHeader>
        <CardContent className="space-y-5">
          {/* Steam */}
          <div className="rounded-lg border p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-medium">Steam</h3>
                {syncQuery.data?.steam.configured ? (
                  <Badge variant="success">Configured</Badge>
                ) : (
                  <Badge variant="warning">Not configured</Badge>
                )}
              </div>
              <Button
                size="xs"
                variant="outline"
                disabled={
                  !syncQuery.data?.steam.configured ||
                  steamSyncMutation.isPending
                }
                onClick={() => steamSyncMutation.mutate()}
              >
                <HugeiconsIcon icon={RefreshIcon} size={13} />
                {steamSyncMutation.isPending ? "Syncing…" : "Sync Now"}
              </Button>
            </div>

            {syncQuery.data?.steam.configured ? (
              <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground tabular-nums">
                <span>SteamID: {syncQuery.data.steam.steamId}</span>
                <span>
                  Tracked games: {syncQuery.data.steam.trackedGames}
                </span>
                <span>
                  Last sync:{" "}
                  {formatRelativeTime(syncQuery.data.steam.lastSyncedAt)}
                </span>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                Set <code className="font-mono">STEAM_API_KEY</code> and{" "}
                <code className="font-mono">STEAM_ID</code> in your environment
                to enable automatic Steam playtime diffing and live Now Playing.
              </p>
            )}

            {steamSyncFeedback ? (
              <p className="text-xs text-muted-foreground">
                {steamSyncFeedback}
              </p>
            ) : null}
            {syncQuery.data?.steam.lastError ? (
              <p className="text-xs text-destructive">
                Last error: {syncQuery.data.steam.lastError}
              </p>
            ) : null}
          </div>

          {/* Epic Games */}
          <div className="rounded-lg border p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-medium">Epic Games</h3>
                {syncQuery.data?.epic.connected ? (
                  <Badge variant="success">Connected</Badge>
                ) : syncQuery.data?.epic.needsReconnect ? (
                  <Badge variant="destructive">Reconnect needed</Badge>
                ) : (
                  <Badge variant="outline">Disconnected</Badge>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                {syncQuery.data?.epic.connected ? (
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={epicSyncMutation.isPending}
                    onClick={() => epicSyncMutation.mutate()}
                  >
                    <HugeiconsIcon icon={RefreshIcon} size={13} />
                    {epicSyncMutation.isPending ? "Syncing…" : "Sync Now"}
                  </Button>
                ) : null}
                {syncQuery.data?.epic.accountId ? (
                  <Button
                    size="xs"
                    variant="ghost"
                    disabled={epicDisconnectMutation.isPending}
                    onClick={() => epicDisconnectMutation.mutate()}
                  >
                    Disconnect
                  </Button>
                ) : null}
              </div>
            </div>

            {syncQuery.data?.epic.connected ? (
              <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground tabular-nums">
                <span>Account: {syncQuery.data.epic.accountId}</span>
                <span>Tracked games: {syncQuery.data.epic.trackedGames}</span>
                <span>
                  Last sync:{" "}
                  {formatRelativeTime(syncQuery.data.epic.lastSyncedAt)}
                </span>
              </div>
            ) : (
              <div className="space-y-2.5">
                <p className="text-xs text-muted-foreground">
                  1. Open Epic&apos;s authorization page, sign in, and copy the{" "}
                  <code className="font-mono">authorizationCode</code> value
                  from the JSON response. 2. Paste it below.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  {syncQuery.data?.epic.authorizeUrl ? (
                    <a
                      href={syncQuery.data.epic.authorizeUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-8 items-center gap-1.5 rounded-md border bg-background px-2.5 text-xs font-medium hover:bg-muted"
                    >
                      <HugeiconsIcon icon={LinkSquare02Icon} size={13} />
                      Open Epic Login
                    </a>
                  ) : null}
                  <div className="flex flex-1 min-w-52 gap-1.5">
                    <Input
                      value={epicCode}
                      onChange={(e) => setEpicCode(e.target.value)}
                      placeholder="Paste authorizationCode…"
                      className="h-8 text-xs"
                    />
                    <Button
                      size="sm"
                      disabled={
                        !epicCode.trim() || epicConnectMutation.isPending
                      }
                      onClick={() => epicConnectMutation.mutate()}
                    >
                      {epicConnectMutation.isPending
                        ? "Connecting…"
                        : "Connect"}
                    </Button>
                  </div>
                </div>
              </div>
            )}

            {epicSyncFeedback ? (
              <p className="text-xs text-muted-foreground">{epicSyncFeedback}</p>
            ) : null}
            {syncQuery.data?.epic.lastError ? (
              <p className="text-xs text-destructive">
                Last error: {syncQuery.data.epic.lastError}
              </p>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {/* 2. API & Scrobble Tokens */}
      <Card>
        <CardHeader>
          <CardTitle>API & Scrobble Tokens</CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          <form
            onSubmit={handleCreateToken}
            className="flex flex-wrap items-end gap-2"
          >
            <div className="flex-1 min-w-44">
              <label className="text-xs text-muted-foreground">Label</label>
              <Input
                required
                value={tokenLabel}
                onChange={(e) => setTokenLabel(e.target.value)}
                placeholder="e.g. abhi.now website or Pano Scrobbler"
              />
            </div>
            <div>
              <label className="text-xs text-muted-foreground block">
                Scope
              </label>
              <select
                value={tokenScope}
                onChange={(e) => setTokenScope(e.target.value as TokenScope)}
                className="h-9 rounded-md border bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-primary/20"
              >
                <option value="read">read (/api/v1/*)</option>
                <option value="scrobble">scrobble (ListenBrainz & games)</option>
              </select>
            </div>
            <Button
              type="submit"
              disabled={!tokenLabel.trim() || createTokenMutation.isPending}
            >
              <HugeiconsIcon icon={Key01Icon} size={14} />
              Create token
            </Button>
          </form>

          {revealedToken ? (
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/8 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-emerald-800 dark:text-emerald-300">
                  Token created for {revealedToken.label} ({revealedToken.scope}
                  ) — copy it now, it will not be shown again:
                </p>
                <CopyButton text={revealedToken.rawToken} />
              </div>
              <pre className="overflow-x-auto rounded bg-background/80 p-2 font-mono text-xs select-all border">
                {revealedToken.rawToken}
              </pre>
            </div>
          ) : null}

          {/* Token list */}
          {tokensQuery.data && tokensQuery.data.tokens.length > 0 ? (
            <ul className="divide-y rounded-lg border">
              {tokensQuery.data.tokens.map((tok) => (
                <li
                  key={tok.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-sm"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-medium truncate">{tok.label}</span>
                      <Badge
                        variant={tok.scope === "read" ? "secondary" : "outline"}
                      >
                        {tok.scope}
                      </Badge>
                      {tok.revokedAt ? (
                        <Badge variant="destructive">Revoked</Badge>
                      ) : null}
                    </div>
                    <p className="text-xs text-muted-foreground font-mono tabular-nums">
                      {tok.tokenPrefix}… · Last used:{" "}
                      {formatRelativeTime(tok.lastUsedAt)}
                    </p>
                  </div>
                  {!tok.revokedAt ? (
                    <Button
                      size="xs"
                      variant="ghost"
                      className="text-destructive hover:text-destructive"
                      disabled={revokeTokenMutation.isPending}
                      onClick={() => revokeTokenMutation.mutate(tok.id)}
                    >
                      Revoke
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-muted-foreground">
              No tokens created yet.
            </p>
          )}

          {/* Integration snippets */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
            <div className="rounded-lg border bg-muted/30 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium">
                  Read API Snippet (abhi.now)
                </span>
                <CopyButton text={readSnippet} />
              </div>
              <pre className="overflow-x-auto text-[11px] font-mono text-muted-foreground">
                {readSnippet}
              </pre>
              <p className="text-[11px] text-muted-foreground">
                Endpoints: <code>/api/v1/overview</code>,{" "}
                <code>/api/v1/diary</code>, <code>/api/v1/music</code>,{" "}
                <code>/api/v1/now-playing</code>, <code>/api/v1/feed.json</code>
              </p>
            </div>

            <div className="rounded-lg border bg-muted/30 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium">
                  ListenBrainz Scrobble Endpoint
                </span>
                <CopyButton text={scrobbleEndpoint} />
              </div>
              <pre className="overflow-x-auto text-[11px] font-mono text-muted-foreground">
                {scrobbleEndpoint}
              </pre>
              <p className="text-[11px] text-muted-foreground">
                Point Pano Scrobbler, Web Scrobbler, Navidrome, or{" "}
                <code>multi-scrobbler</code> to this base URL (or{" "}
                <code>{origin}</code>) with a <code>scrobble</code> token —
                clients append <code>/1/validate-token</code> and{" "}
                <code>/1/submit-listens</code> automatically.
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 3. Metadata Provider Health */}
      <Card>
        <CardHeader>
          <CardTitle>Metadata Providers</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {(settingsQuery.data?.providers ?? []).map((p) => (
              <div
                key={p.provider}
                className="flex items-center justify-between gap-2 rounded-lg border px-3.5 py-2.5"
              >
                <div>
                  <p className="text-sm font-medium">{p.label}</p>
                  <p className="text-xs text-muted-foreground">
                    {p.note || p.kinds.join(", ")}
                  </p>
                </div>
                <Badge variant={p.configured ? "success" : "warning"}>
                  {p.configured ? "Ready" : "Missing key"}
                </Badge>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* 4. Imports & Export */}
      <Card>
        <CardHeader>
          <CardTitle>Imports & Backup Export</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border p-3.5">
            <div className="space-y-0.5">
              <p className="text-sm font-medium">
                Spotify Extended Streaming History
              </p>
              <p className="text-xs text-muted-foreground">
                Upload one or more{" "}
                <code className="font-mono">Streaming_History_Audio_*.json</code>{" "}
                files. Skips (&lt;30s), podcasts, and ±120s duplicates are
                filtered automatically.
              </p>
            </div>
            <label className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border bg-background px-3 text-xs font-medium hover:bg-muted cursor-pointer">
              <HugeiconsIcon icon={Upload01Icon} size={14} />
              {importing ? "Importing…" : "Choose JSON files"}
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
            <p className="text-xs text-emerald-700 dark:text-emerald-300 tabular-nums">
              Imported {importSummary.imported.toLocaleString()} listens (
              {importSummary.skippedDuplicates.toLocaleString()} duplicates,{" "}
              {importSummary.skippedShort.toLocaleString()} skips &lt;30s,{" "}
              {importSummary.skippedNonTrack.toLocaleString()} non-tracks
              ignored).
            </p>
          ) : null}
          {importError ? (
            <p className="text-xs text-destructive">{importError}</p>
          ) : null}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border p-3.5">
            <div className="space-y-0.5">
              <p className="text-sm font-medium">Full JSON Snapshot</p>
              <p className="text-xs text-muted-foreground">
                Download every media item, consumption log, and music listen as
                a portable JSON archive.
              </p>
            </div>
            <a
              href="/api/export"
              download
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border bg-background px-3 text-xs font-medium hover:bg-muted"
            >
              <HugeiconsIcon icon={Download01Icon} size={14} />
              Export JSON
            </a>
          </div>
        </CardContent>
      </Card>

      {/* 5. Profile Settings */}
      <Card>
        <CardHeader>
          <CardTitle>Profile</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSaveProfile} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-muted-foreground">
                  Display name
                </label>
                <Input
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                />
              </div>
              <div>
                <label className="text-xs text-muted-foreground">
                  Username (ListenBrainz)
                </label>
                <Input
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                />
              </div>
            </div>

            <div>
              <label className="text-xs text-muted-foreground">
                Bio / Tagline
              </label>
              <Textarea
                rows={2}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Watching, playing, reading, listening"
              />
            </div>

            <div>
              <label className="text-xs text-muted-foreground">
                Timezone (IANA)
              </label>
              <Input
                required
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                placeholder="Asia/Kolkata"
              />
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <span className="text-xs text-muted-foreground">
                {profileMessage ?? ""}
              </span>
              <Button
                type="submit"
                size="sm"
                disabled={saveProfile.isPending}
              >
                {saveProfile.isPending ? "Saving…" : "Save profile"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
