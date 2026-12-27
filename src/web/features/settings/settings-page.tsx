import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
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
  useMemo,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import {
  LIBRARY_SECTIONS,
  type ApiTokenSummary,
  type LibrarySection,
  type ProviderHealthEntry,
  type SpotifyImportSummary,
  type SyncRunResult,
  type TokenScope,
} from "../../../shared/types";
import type { SettingsTab } from "@/routes/settings";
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
import {
  formatDuration,
  formatRelativeTime,
  MEDIA_KIND_COLORS,
} from "@/lib/format";
import { LIBRARY_SECTION_LABELS } from "@/lib/library-routes";
import { invalidateMediaQueries } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { KindIcon } from "@/components/media-poster";
import { SelectField } from "@/components/select-field";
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
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Input, Textarea } from "@/components/ui/input";
import { IgnoredItemsSection } from "./ignored-items-section";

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

const TAB_ITEMS: Array<{ id: SettingsTab; label: string }> = [
  { id: "integrations", label: "Integrations" },
  { id: "api", label: "API & Scrobbling" },
  { id: "visibility", label: "Visibility" },
  { id: "data", label: "Data & System" },
  { id: "general", label: "General" },
];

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

export function SettingsPage() {
  const search = useSearch({ from: "/settings" });
  const navigate = useNavigate({ from: "/settings" });
  const activeTab: SettingsTab = search.tab ?? "integrations";

  const setActiveTab = (next: SettingsTab) => {
    void navigate({
      search: (prev) => ({
        ...prev,
        tab: next === "integrations" ? undefined : next,
      }),
      replace: true,
    });
  };

  const queryClient = useQueryClient();
  const origin =
    typeof window !== "undefined"
      ? window.location.origin
      : "https://scrobbl.example.com";

  const settingsQuery = useQuery({
    queryKey: ["settings"],
    queryFn: fetchSettings,
  });
  const tokensQuery = useQuery({
    queryKey: ["tokens"],
    queryFn: fetchTokens,
    enabled: activeTab === "api",
  });
  const syncQuery = useQuery({
    queryKey: ["sync-status"],
    queryFn: fetchSyncStatus,
  });

  // Profile form state
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [bio, setBio] = useState("");
  const [timezone, setTimezone] = useState(
    () => getBrowserTimezone() ?? "UTC",
  );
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

  // Confirmation & modal dialog state
  const [tokenToRevoke, setTokenToRevoke] = useState<ApiTokenSummary | null>(
    null,
  );
  const [confirmDisconnectEpic, setConfirmDisconnectEpic] = useState(false);
  const [epicModalOpen, setEpicModalOpen] = useState(false);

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

  const updateVisibleLibraries = useMutation({
    mutationFn: (visibleLibraries: LibrarySection[]) =>
      updateSettings({ visibleLibraries }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["settings"] });
    },
  });

  const visibleLibraries =
    settingsQuery.data?.profile.visibleLibraries ?? [...LIBRARY_SECTIONS];

  const handleToggleLibrary = (section: LibrarySection, enabled: boolean) => {
    const next = enabled
      ? LIBRARY_SECTIONS.filter(
          (s) => visibleLibraries.includes(s) || s === section,
        )
      : visibleLibraries.filter((s) => s !== section);
    updateVisibleLibraries.mutate(next);
  };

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
      await queryClient.invalidateQueries({ queryKey: ["settings"] });
    },
  });

  const revokeTokenMutation = useMutation({
    mutationFn: (id: string) => revokeToken(id),
    onSuccess: async () => {
      setTokenToRevoke(null);
      await queryClient.invalidateQueries({ queryKey: ["tokens"] });
      await queryClient.invalidateQueries({ queryKey: ["settings"] });
    },
  });

  // Game Sync state
  const [epicCode, setEpicCode] = useState("");
  const [epicModalError, setEpicModalError] = useState<string | null>(null);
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

  const handleConnectEpicSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!epicCode.trim()) return;
    setEpicModalError(null);
    epicConnectMutation.mutate();
  };

  const integrationsAttention = useMemo<"error" | "warning" | null>(() => {
    if (
      syncQuery.data?.epic.needsReconnect ||
      syncQuery.data?.epic.lastError ||
      syncQuery.data?.steam.lastError
    ) {
      return "error";
    }
    const hasMissingProvider = (settingsQuery.data?.providers ?? []).some(
      (p) => !p.configured,
    );
    return hasMissingProvider ? "warning" : null;
  }, [syncQuery.data, settingsQuery.data?.providers]);

  const ignoredCount = settingsQuery.data?.ignoredCount ?? 0;
  const instance = settingsQuery.data?.instance;

  const readSnippet = `curl -H "Authorization: Bearer <READ_TOKEN>" \\
  "${origin}/api/v1/overview?range=30d"`;

  const scrobbleEndpoint = `${origin}/apis/listenbrainz`;

  return (
    <main className="page-shell space-y-6">
      <div className="page-heading">
        <div>
          <h1>Settings</h1>
          <p>
            Integrations, scrobbling, visibility rules, backups, and instance
            preferences.
          </p>
        </div>
      </div>

      {/* Horizontal Settings Sub-Navigation */}
      <nav
        aria-label="Settings sections"
        className="flex items-center gap-1.5 overflow-x-auto border-b border-border pb-3 -mx-1 px-1"
      >
        {TAB_ITEMS.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={active ? "page" : undefined}
              onClick={() => setActiveTab(item.id)}
              className={cn(
                "inline-flex shrink-0 items-center gap-2 rounded-[var(--radius)] px-3.5 py-2 text-sm transition-colors whitespace-nowrap cursor-pointer",
                active
                  ? "bg-secondary text-foreground font-semibold"
                  : "font-medium text-muted-foreground hover:bg-secondary/65 hover:text-foreground",
              )}
            >
              <span>{item.label}</span>
              {item.id === "integrations" && integrationsAttention ? (
                <span
                  aria-hidden="true"
                  className={cn(
                    "h-2 w-2 rounded-full",
                    integrationsAttention === "error"
                      ? "bg-destructive"
                      : "bg-amber-500",
                  )}
                />
              ) : null}
              {item.id === "visibility" && ignoredCount > 0 ? (
                <span className="rounded-full bg-background/80 border border-border px-1.5 py-px text-xs font-medium text-muted-foreground tabular-nums leading-tight">
                  {ignoredCount}
                </span>
              ) : null}
            </button>
          );
        })}
      </nav>

      {/* TAB 1: INTEGRATIONS */}
      {activeTab === "integrations" ? (
        <div className="space-y-6">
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
                    <h3 className="text-base font-medium text-foreground">
                      Steam
                    </h3>
                    {syncQuery.data?.steam.configured ? (
                      <Badge variant="success">Connected</Badge>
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
                      className={
                        steamSyncMutation.isPending ? "spin" : undefined
                      }
                    />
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
                  <p className="text-sm text-muted-foreground leading-relaxed">
                    Set{" "}
                    <code className="rounded bg-secondary px-1.5 py-0.5 font-mono text-xs text-foreground">
                      STEAM_API_KEY
                    </code>{" "}
                    and{" "}
                    <code className="rounded bg-secondary px-1.5 py-0.5 font-mono text-xs text-foreground">
                      STEAM_ID
                    </code>{" "}
                    in your environment to enable automatic Steam playtime
                    diffing and live Now Playing.
                  </p>
                )}

                {steamSyncFeedback ? (
                  <p className="text-sm text-foreground">{steamSyncFeedback}</p>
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
                      <Badge variant="outline">Not connected</Badge>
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
                        {syncQuery.data?.epic.needsReconnect
                          ? "Reconnect Epic"
                          : "Connect Epic"}
                      </Button>
                    )}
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
                  <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground tabular-nums">
                    <span>Account: {syncQuery.data.epic.accountId}</span>
                    <span>
                      Tracked games: {syncQuery.data.epic.trackedGames}
                    </span>
                    <span>
                      Last sync:{" "}
                      {formatRelativeTime(syncQuery.data.epic.lastSyncedAt)}
                    </span>
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground leading-relaxed">
                    {syncQuery.data?.epic.needsReconnect
                      ? "Your Epic Games session expired. Re-authorize to resume automatic playtime syncing."
                      : "Connect via a 2-step Epic authorization code to track Epic Games library playtime automatically."}
                  </p>
                )}

                {epicSyncFeedback ? (
                  <p className="text-sm text-foreground">{epicSyncFeedback}</p>
                ) : null}
                {syncQuery.data?.epic.lastError ? (
                  <p className="text-sm text-destructive">
                    Last error: {syncQuery.data.epic.lastError}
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
                {(settingsQuery.data?.providers ?? []).map((p) => (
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
        </div>
      ) : null}

      {/* TAB 2: API & SCROBBLING */}
      {activeTab === "api" ? (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <div>
                <CardTitle>API &amp; Scrobble Tokens</CardTitle>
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
                    placeholder="e.g. Personal website or Pano Scrobbler"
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
                      {
                        value: "scrobble",
                        label: "scrobble (ListenBrainz & games)",
                      },
                    ]}
                  />
                </div>
                <Button
                  type="submit"
                  variant="default"
                  disabled={!tokenLabel.trim() || createTokenMutation.isPending}
                >
                  <HugeiconsIcon icon={Key01Icon} size={15} />
                  Create Token
                </Button>
              </form>

              {revealedToken ? (
                <div className="rounded-[var(--radius)] border border-border bg-[var(--success)] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-medium text-[var(--success-foreground)]">
                      Token created for {revealedToken.label} (
                      {revealedToken.scope}) — copy it now, it will not be shown
                      again:
                    </p>
                    <CopyButton text={revealedToken.rawToken} />
                  </div>
                  <pre className="overflow-x-auto rounded-lg bg-card p-3 font-mono text-sm text-foreground select-all border border-border">
                    {revealedToken.rawToken}
                  </pre>
                </div>
              ) : null}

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
                            variant={
                              tok.scope === "read" ? "secondary" : "outline"
                            }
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
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div>
                <CardTitle>Endpoints &amp; Setup</CardTitle>
                <CardDescription>
                  Connect external scrobblers or pull read-only data into your
                  own site
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="code-panel">
                  <div className="code-panel-header">
                    <span>Read API Snippet</span>
                    <CopyButton text={readSnippet} />
                  </div>
                  <pre className="font-mono">
                    <code>{readSnippet}</code>
                  </pre>
                  <div className="code-panel-note">
                    Endpoints: <code>/api/v1/overview</code>,{" "}
                    <code>/api/v1/diary</code>, <code>/api/v1/music</code>,{" "}
                    <code>/api/v1/now-playing</code>,{" "}
                    <code>/api/v1/feed.json</code>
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
        </div>
      ) : null}

      {/* TAB 3: VISIBILITY */}
      {activeTab === "visibility" ? (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <div>
                <CardTitle>Sidebar Libraries</CardTitle>
                <CardDescription>
                  Choose which media library pages appear in the sidebar
                </CardDescription>
              </div>
              <Badge variant="outline" className="tabular-nums">
                {visibleLibraries.length} of {LIBRARY_SECTIONS.length} shown
              </Badge>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {LIBRARY_SECTIONS.map((section) => {
                  const checked = visibleLibraries.includes(section);
                  return (
                    <label
                      key={section}
                      className={cn(
                        "flex items-center justify-between gap-3 rounded-[var(--radius)] border px-3.5 py-3 cursor-pointer select-none transition-colors",
                        checked
                          ? "border-border bg-background"
                          : "border-border/60 bg-background/50 opacity-75 hover:opacity-100",
                      )}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={cn(
                            "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border",
                            MEDIA_KIND_COLORS[section].badge,
                          )}
                        >
                          <KindIcon kind={section} size={14} />
                        </span>
                        <span className="text-sm font-medium text-foreground truncate">
                          {LIBRARY_SECTION_LABELS[section]}
                        </span>
                      </span>
                      <Checkbox
                        checked={checked}
                        disabled={
                          settingsQuery.isLoading ||
                          updateVisibleLibraries.isPending
                        }
                        onCheckedChange={(next) =>
                          handleToggleLibrary(section, Boolean(next))
                        }
                      />
                    </label>
                  );
                })}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div>
                <CardTitle>Visibility Rules</CardTitle>
                <CardDescription>
                  Keep logging specific titles privately while excluding them
                  from public endpoints and views
                </CardDescription>
              </div>
              {settingsQuery.data ? (
                <Badge variant="outline" className="tabular-nums">
                  {settingsQuery.data.ignoredCount} ignored
                </Badge>
              ) : null}
            </CardHeader>
            <CardContent>
              <div className="rounded-[var(--radius)] border border-border bg-background p-4">
                <label className="flex items-start gap-3 cursor-pointer select-none">
                  <Checkbox
                    checked={Boolean(
                      settingsQuery.data?.profile.hideIgnoredItems,
                    )}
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
                      Playing. Ignored items are always hidden from the public
                      Read API and feeds while still being logged in the
                      background.
                    </span>
                  </span>
                </label>
              </div>
            </CardContent>
          </Card>

          <IgnoredItemsSection />
        </div>
      ) : null}

      {/* TAB 4: DATA & SYSTEM */}
      {activeTab === "data" ? (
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
                  <p className="text-xs text-muted-foreground">
                    Music Scrobbles
                  </p>
                  <p className="text-xl font-semibold text-foreground tabular-nums">
                    {instance
                      ? instance.musicListensCount.toLocaleString()
                      : "—"}
                  </p>
                </div>
                <div className="bg-background p-4 space-y-1">
                  <p className="text-xs text-muted-foreground">Active Tokens</p>
                  <p className="text-xl font-semibold text-foreground tabular-nums">
                    {instance
                      ? instance.activeTokensCount.toLocaleString()
                      : "—"}
                  </p>
                </div>
              </div>

              {syncQuery.data ? (
                <p className="text-xs text-muted-foreground tabular-nums">
                  Background game sync scheduler active · Polls every{" "}
                  {syncQuery.data.intervalMinutes} minutes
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
                    Download every media item, consumption log, and music listen
                    as a portable JSON archive.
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
      ) : null}

      {/* TAB 5: GENERAL */}
      {activeTab === "general" ? (
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Profile &amp; Preferences</CardTitle>
              <CardDescription>
                Public API identity, ListenBrainz username, and timezone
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
                      Use Browser ({browserTimezone})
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
                    placeholder="Search timezone (e.g. Europe/London, America/New_York)…"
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
                  {saveProfile.isPending ? "Saving…" : "Save Changes"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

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
            syncQuery.data?.epic.needsReconnect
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
                {syncQuery.data?.epic.authorizeUrl ? (
                  <a
                    href={syncQuery.data.epic.authorizeUrl}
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
              {revokeTokenMutation.isPending ? "Revoking…" : "Revoke Token"}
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
    </main>
  );
}
