import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowRight01Icon,
  Copy01Icon,
  Download01Icon,
  Key01Icon,
  LinkSquare02Icon,
  Logout01Icon,
  RefreshIcon,
  Tick02Icon,
  Upload01Icon,
  ViewOffIcon,
} from "@hugeicons/core-free-icons";
import {
  useEffect,
  useMemo,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import type {
  ApiTokenSummary,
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
import { cn } from "@/lib/utils";
import { SelectField } from "@/components/select-field";
import { SignOutConfirmDialog } from "@/components/sign-out-dialog";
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
import { Checkbox } from "@/components/ui/checkbox";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox";
import { Input, Textarea } from "@/components/ui/input";

const FALLBACK_TIMEZONES = [
  "UTC",
  "Asia/Kolkata",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "Europe/London",
  "Europe/Berlin",
  "Europe/Paris",
  "Asia/Tokyo",
  "Asia/Singapore",
  "Australia/Sydney",
];

function getSupportedTimezones(): string[] {
  try {
    if (
      typeof Intl !== "undefined" &&
      typeof Intl.supportedValuesOf === "function"
    ) {
      const supported = Intl.supportedValuesOf("timeZone");
      if (supported.length > 0) {
        return supported.includes("UTC") ? supported : ["UTC", ...supported];
      }
    }
  } catch {
    // fall back to curated list
  }
  return FALLBACK_TIMEZONES;
}

function getBrowserTimezone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    return null;
  }
}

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
    <Button size="sm" variant="outline" onClick={handleCopy}>
      <HugeiconsIcon icon={copied ? Tick02Icon : Copy01Icon} size={14} />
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

  const browserTimezone = useMemo(() => getBrowserTimezone(), []);
  const timezoneOptions = useMemo(() => {
    const base = getSupportedTimezones();
    const extra = new Set<string>();
    if (timezone && !base.includes(timezone)) extra.add(timezone);
    if (browserTimezone && !base.includes(browserTimezone)) {
      extra.add(browserTimezone);
    }
    return extra.size > 0 ? [...extra, ...base] : base;
  }, [timezone, browserTimezone]);

  // Confirmation dialog state
  const [tokenToRevoke, setTokenToRevoke] = useState<ApiTokenSummary | null>(
    null,
  );
  const [confirmDisconnectEpic, setConfirmDisconnectEpic] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);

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

  const toggleHideIgnored = useMutation({
    mutationFn: (hideIgnoredItems: boolean) =>
      updateSettings({ hideIgnoredItems }),
    onSuccess: async () => {
      await invalidateMediaQueries(queryClient);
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
      setTokenToRevoke(null);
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
      setConfirmDisconnectEpic(false);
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
    <main className="page-shell space-y-6">
      <div className="page-heading">
        <div>
          <h1>Settings</h1>
          <p>
            Tokens, automatic game store sync, historical imports, and profile.
          </p>
        </div>
      </div>

      {/* 1. Game Store Sync (Steam & Epic Games) */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Game Store Sync</CardTitle>
            <CardDescription>
              Automatic playtime diffing and live presence
            </CardDescription>
          </div>
          {syncQuery.data ? (
            <Badge variant="outline">
              Polls every {syncQuery.data.intervalMinutes}m
            </Badge>
          ) : null}
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Steam */}
          <div className="rounded-[var(--radius)] border border-border bg-background p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <h3 className="text-base font-medium text-foreground">Steam</h3>
                {syncQuery.data?.steam.configured ? (
                  <Badge variant="success">Configured</Badge>
                ) : (
                  <Badge variant="warning">Not configured</Badge>
                )}
              </div>
              <Button
                size="sm"
                variant="outline"
                disabled={
                  !syncQuery.data?.steam.configured ||
                  steamSyncMutation.isPending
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

            {syncQuery.data?.steam.configured ? (
              <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground tabular-nums">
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
              <p className="text-sm text-muted-foreground leading-relaxed">
                Set <code className="font-mono">STEAM_API_KEY</code> and{" "}
                <code className="font-mono">STEAM_ID</code> in your environment
                to enable automatic Steam playtime diffing and live Now Playing.
              </p>
            )}

            {steamSyncFeedback ? (
              <p className="text-sm text-muted-foreground">
                {steamSyncFeedback}
              </p>
            ) : null}
            {syncQuery.data?.steam.lastError ? (
              <p className="text-sm text-destructive">
                Last error: {syncQuery.data.steam.lastError}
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
                {syncQuery.data?.epic.connected ? (
                  <Badge variant="success">Connected</Badge>
                ) : syncQuery.data?.epic.needsReconnect ? (
                  <Badge variant="destructive">Reconnect needed</Badge>
                ) : (
                  <Badge variant="outline">Disconnected</Badge>
                )}
              </div>

              <div className="flex items-center gap-2">
                {syncQuery.data?.epic.connected ? (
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
                ) : null}
                {syncQuery.data?.epic.accountId ? (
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

            {syncQuery.data?.epic.connected ? (
              <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground tabular-nums">
                <span>Account: {syncQuery.data.epic.accountId}</span>
                <span>Tracked games: {syncQuery.data.epic.trackedGames}</span>
                <span>
                  Last sync:{" "}
                  {formatRelativeTime(syncQuery.data.epic.lastSyncedAt)}
                </span>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground leading-relaxed">
                  1. Open Epic&apos;s authorization page, sign in, and copy the{" "}
                  <code className="font-mono">authorizationCode</code> value
                  from the JSON response. 2. Paste it below.
                </p>
                <div className="flex flex-wrap items-center gap-2.5">
                  {syncQuery.data?.epic.authorizeUrl ? (
                    <a
                      href={syncQuery.data.epic.authorizeUrl}
                      target="_blank"
                      rel="noreferrer"
                      data-slot="button"
                      data-variant="outline"
                      className={cn(
                        buttonVariants({ variant: "outline" }),
                        "hover:no-underline",
                      )}
                    >
                      <HugeiconsIcon icon={LinkSquare02Icon} size={15} />
                      Open Epic Login
                    </a>
                  ) : null}
                  <div className="flex flex-1 min-w-56 gap-2">
                    <Input
                      value={epicCode}
                      onChange={(e) => setEpicCode(e.target.value)}
                      placeholder="Paste authorizationCode…"
                    />
                    <Button
                      variant="default"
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
              <p className="text-sm text-muted-foreground">
                {epicSyncFeedback}
              </p>
            ) : null}
            {syncQuery.data?.epic.lastError ? (
              <p className="text-sm text-destructive">
                Last error: {syncQuery.data.epic.lastError}
              </p>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {/* 2. Ignored Items & Visibility */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Ignored Items &amp; Visibility</CardTitle>
            <CardDescription>
              Keep logging specific titles while excluding them from public
              endpoints and views
            </CardDescription>
          </div>
          {settingsQuery.data ? (
            <Badge variant="outline" className="tabular-nums">
              {settingsQuery.data.ignoredCount} ignored
            </Badge>
          ) : null}
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="rounded-[var(--radius)] border border-border bg-background p-4">
            <label className="flex items-start gap-3 cursor-pointer select-none">
              <Checkbox
                checked={Boolean(settingsQuery.data?.profile.hideIgnoredItems)}
                disabled={
                  settingsQuery.isLoading || toggleHideIgnored.isPending
                }
                onCheckedChange={(checked) =>
                  toggleHideIgnored.mutate(Boolean(checked))
                }
                className="mt-0.5"
              />
              <span className="space-y-1">
                <span className="block text-sm font-medium text-foreground">
                  Hide ignored items across all views
                </span>
                <span className="block text-sm text-muted-foreground leading-relaxed">
                  Hide ignored media items from Overview, Diary, and Now
                  Playing. Ignored items are always hidden from the public Read
                  API and feeds while still being logged in the background.
                </span>
              </span>
            </label>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-[var(--radius)] border border-border bg-background p-4">
            <div className="space-y-1">
              <p className="text-sm font-medium text-foreground">
                Ignored Media Items
              </p>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Add titles before auto-tracking picks them up, or restore
                previously ignored items.
              </p>
            </div>
            <Link
              to="/settings/ignored"
              data-slot="button"
              data-variant="outline"
              className={cn(
                buttonVariants({ variant: "outline" }),
                "shrink-0 hover:no-underline",
              )}
            >
              <HugeiconsIcon icon={ViewOffIcon} size={15} />
              Manage Ignored Items
              <HugeiconsIcon icon={ArrowRight01Icon} size={15} />
            </Link>
          </div>
        </CardContent>
      </Card>

      {/* 3. API & Scrobble Tokens */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle>API & Scrobble Tokens</CardTitle>
            <CardDescription>
              Scoped tokens for read APIs and ListenBrainz scrobblers
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          <form
            onSubmit={handleCreateToken}
            className="flex flex-wrap items-end gap-3"
          >
            <div className="flex-1 min-w-48 space-y-1.5">
              <label className="block text-sm text-muted-foreground">
                Label
              </label>
              <Input
                required
                value={tokenLabel}
                onChange={(e) => setTokenLabel(e.target.value)}
                placeholder="e.g. abhi.now website or Pano Scrobbler"
              />
            </div>
            <div className="w-full sm:w-64 space-y-1.5">
              <label className="block text-sm text-muted-foreground">
                Scope
              </label>
              <SelectField
                label="Token scope"
                value={tokenScope}
                onValueChange={(next) => setTokenScope(next as TokenScope)}
                options={[
                  { value: "read", label: "read (/api/v1/*)" },
                  { value: "scrobble", label: "scrobble (ListenBrainz & games)" },
                ]}
              />
            </div>
            <Button
              type="submit"
              variant="default"
              disabled={!tokenLabel.trim() || createTokenMutation.isPending}
            >
              <HugeiconsIcon icon={Key01Icon} size={15} />
              Create token
            </Button>
          </form>

          {revealedToken ? (
            <div className="rounded-[var(--radius)] border border-border bg-[var(--success)] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium text-[var(--success-foreground)]">
                  Token created for {revealedToken.label} ({revealedToken.scope}
                  ) — copy it now, it will not be shown again:
                </p>
                <CopyButton text={revealedToken.rawToken} />
              </div>
              <pre className="overflow-x-auto rounded-lg bg-card p-3 font-mono text-sm text-foreground select-all border border-border">
                {revealedToken.rawToken}
              </pre>
            </div>
          ) : null}

          {/* Token list */}
          {tokensQuery.data && tokensQuery.data.tokens.length > 0 ? (
            <ul className="divide-y divide-border rounded-[var(--radius)] border border-border overflow-hidden">
              {tokensQuery.data.tokens.map((tok) => (
                <li
                  key={tok.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm bg-background"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-foreground truncate">
                        {tok.label}
                      </span>
                      <Badge
                        variant={tok.scope === "read" ? "secondary" : "outline"}
                      >
                        {tok.scope}
                      </Badge>
                      {tok.revokedAt ? (
                        <Badge variant="destructive">Revoked</Badge>
                      ) : null}
                    </div>
                    <p className="text-sm text-muted-foreground font-mono tabular-nums">
                      {tok.tokenPrefix}… · Last used:{" "}
                      {formatRelativeTime(tok.lastUsedAt)}
                    </p>
                  </div>
                  {!tok.revokedAt ? (
                    <Button
                      size="sm"
                      variant="destructive"
                      disabled={revokeTokenMutation.isPending}
                      onClick={() => setTokenToRevoke(tok)}
                    >
                      Revoke
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">
              No tokens created yet.
            </p>
          )}

          {/* Integration snippets */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
            <div className="code-panel">
              <div className="code-panel-header">
                <span>Read API Snippet (abhi.now)</span>
                <CopyButton text={readSnippet} />
              </div>
              <pre className="font-mono">
                <code>{readSnippet}</code>
              </pre>
              <div className="code-panel-note">
                Endpoints: <code>/api/v1/overview</code>,{" "}
                <code>/api/v1/diary</code>, <code>/api/v1/music</code>,{" "}
                <code>/api/v1/now-playing</code>, <code>/api/v1/feed.json</code>
              </div>
            </div>

            <div className="code-panel">
              <div className="code-panel-header">
                <span>ListenBrainz Scrobble Endpoint</span>
                <CopyButton text={scrobbleEndpoint} />
              </div>
              <pre className="font-mono">
                <code>{scrobbleEndpoint}</code>
              </pre>
              <div className="code-panel-note">
                Point Pano Scrobbler, Web Scrobbler, Navidrome, or{" "}
                <code>multi-scrobbler</code> to this base URL (or{" "}
                <code>{origin}</code>) with a <code>scrobble</code> token —
                clients append <code>/1/validate-token</code> and{" "}
                <code>/1/submit-listens</code> automatically.
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 3. Metadata Provider Health */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Metadata Providers</CardTitle>
            <CardDescription>
              Upstream search & artwork integrations
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {(settingsQuery.data?.providers ?? []).map((p) => (
              <div
                key={p.provider}
                className="flex items-center justify-between gap-3 rounded-[var(--radius)] border border-border bg-background px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground">
                    {p.label}
                  </p>
                  <p className="text-sm text-muted-foreground truncate">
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
          <div>
            <CardTitle>Imports & Backup Export</CardTitle>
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
                <code className="font-mono">Streaming_History_Audio_*.json</code>{" "}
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

      {/* 5. Profile Settings */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Profile</CardTitle>
            <CardDescription>
              Display details and ListenBrainz identity
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSaveProfile} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="block text-sm text-muted-foreground">
                  Display name
                </label>
                <Input
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-sm text-muted-foreground">
                  Username (ListenBrainz)
                </label>
                <Input
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-sm text-muted-foreground">
                Bio / Tagline
              </label>
              <Textarea
                rows={2}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Watching, playing, reading, listening"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-sm text-muted-foreground">
                  Timezone (IANA)
                </label>
                {browserTimezone && browserTimezone !== timezone ? (
                  <button
                    type="button"
                    onClick={() => setTimezone(browserTimezone)}
                    className="text-xs text-muted-foreground hover:text-foreground underline underline-offset-2 cursor-pointer"
                  >
                    Use browser ({browserTimezone})
                  </button>
                ) : null}
              </div>
              <Combobox
                items={timezoneOptions}
                value={timezone}
                onValueChange={(next) => {
                  if (next) setTimezone(next);
                }}
                autoHighlight
              >
                <ComboboxInput
                  placeholder="Search timezone (e.g. Asia/Kolkata)…"
                  aria-label="Timezone (IANA)"
                  className="w-full"
                />
                <ComboboxContent>
                  <ComboboxEmpty>No matching timezone found.</ComboboxEmpty>
                  <ComboboxList>
                    {(tz: string) => (
                      <ComboboxItem key={tz} value={tz}>
                        {tz}
                      </ComboboxItem>
                    )}
                  </ComboboxList>
                </ComboboxContent>
              </Combobox>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              {profileMessage ? (
                <span className="text-sm text-muted-foreground">
                  {profileMessage}
                </span>
              ) : null}
              <Button
                type="submit"
                variant="default"
                disabled={saveProfile.isPending}
              >
                {saveProfile.isPending ? "Saving…" : "Save profile"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* 6. Danger Zone */}
      <Card className="border-destructive/40">
        <CardHeader>
          <div>
            <CardTitle className="text-destructive">Danger Zone</CardTitle>
            <CardDescription>Session and account access</CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-[var(--radius)] border border-border bg-background p-4">
            <div className="space-y-1">
              <p className="text-sm font-medium text-foreground">Sign out</p>
              <p className="text-sm text-muted-foreground leading-relaxed">
                End your current admin session on this browser. You&apos;ll need
                your admin password to sign back in.
              </p>
            </div>
            <Button
              variant="destructive"
              className="shrink-0"
              onClick={() => setConfirmSignOut(true)}
            >
              <HugeiconsIcon icon={Logout01Icon} size={16} />
              Sign out
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Revoke Token Confirmation */}
      <AlertDialog
        open={Boolean(tokenToRevoke)}
        onOpenChange={(open) => {
          if (!open && !revokeTokenMutation.isPending) setTokenToRevoke(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Revoke &ldquo;{tokenToRevoke?.label}&rdquo;?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Any scrobbler or client using token{" "}
              <code className="font-mono">{tokenToRevoke?.tokenPrefix}…</code>{" "}
              will immediately lose access. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={revokeTokenMutation.isPending}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={revokeTokenMutation.isPending}
              onClick={() => {
                if (tokenToRevoke) {
                  revokeTokenMutation.mutate(tokenToRevoke.id);
                }
              }}
            >
              {revokeTokenMutation.isPending ? "Revoking…" : "Revoke token"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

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

      {/* Sign Out Confirmation */}
      <SignOutConfirmDialog
        open={confirmSignOut}
        onOpenChange={setConfirmSignOut}
      />
    </main>
  );
}
