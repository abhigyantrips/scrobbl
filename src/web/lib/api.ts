import type { OverrideResetField } from "../../shared/validation";
import type {
  ApiTokenSummary,
  AuthStatusResponse,
  ConsumptionLogWithItem,
  CreateTokenResponse,
  DiaryResponse,
  GameSyncPlatform,
  GameSyncStatusResponse,
  IgnoredItemsResponse,
  InstanceInfo,
  ItemDetailResponse,
  ItemSuggestionResponse,
  LibraryResponse,
  LibrarySort,
  MediaItem,
  MediaKind,
  MediaProvider,
  MusicAnalyticsResponse,
  NowPlayingResponse,
  OverviewResponse,
  ProfileSettings,
  ProviderHealthEntry,
  SearchResponse,
  SpotifyImportSummary,
  SyncRunResult,
  TimeRange,
  TokenScope,
} from "../../shared/types";

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
    this.name = "ApiError";
  }
}

export async function apiFetch<T>(
  input: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const response = await fetch(input, {
    credentials: "same-origin",
    ...init,
    headers,
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as {
      error?: string;
      message?: string;
    };
    throw new ApiError(
      response.status,
      body.error || body.message || `Request failed (${response.status})`,
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}

export function fetchAuthStatus(): Promise<AuthStatusResponse> {
  return fetch("/api/auth/me", { credentials: "same-origin" })
    .then((res) => (res.ok ? res.json() : { authenticated: false }))
    .catch(() => ({ authenticated: false }));
}

export function loginAdmin(password: string): Promise<{ ok: true }> {
  return apiFetch("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ password }),
  });
}

export function logoutAdmin(): Promise<{ ok: true }> {
  return apiFetch("/api/auth/logout", { method: "POST" });
}

export function fetchNowPlaying(): Promise<NowPlayingResponse> {
  return apiFetch("/api/v1/now-playing");
}

export function fetchOverview(range: TimeRange): Promise<OverviewResponse> {
  return apiFetch(`/api/v1/overview?range=${encodeURIComponent(range)}`);
}

export type DiaryFetchParams = {
  kind?: "all" | MediaKind;
  tag?: string;
  q?: string;
  from?: string;
  to?: string;
  cursor?: string;
  limit?: number;
};

export function fetchDiary(params: DiaryFetchParams): Promise<DiaryResponse> {
  const qs = new URLSearchParams();
  if (params.kind && params.kind !== "all") qs.set("kind", params.kind);
  if (params.tag) qs.set("tag", params.tag);
  if (params.q?.trim()) qs.set("q", params.q.trim());
  if (params.from) qs.set("from", params.from);
  if (params.to) qs.set("to", params.to);
  if (params.cursor) qs.set("cursor", params.cursor);
  if (params.limit) qs.set("limit", String(params.limit));
  const query = qs.toString();
  return apiFetch(`/api/v1/diary${query ? `?${query}` : ""}`);
}

export type LibraryFetchParams = {
  q?: string;
  tag?: string;
  sort?: LibrarySort;
};

export function fetchLibrary(
  kind: MediaKind,
  params: LibraryFetchParams = {},
): Promise<LibraryResponse> {
  const qs = new URLSearchParams();
  if (params.q?.trim()) qs.set("q", params.q.trim());
  if (params.tag) qs.set("tag", params.tag);
  if (params.sort && params.sort !== "recent") qs.set("sort", params.sort);
  const query = qs.toString();
  return apiFetch(
    `/api/v1/library/${encodeURIComponent(kind)}${query ? `?${query}` : ""}`,
  );
}

export function fetchMusic(params: {
  range: TimeRange;
  cursor?: string;
  limit?: number;
  q?: string;
  artist?: string;
  album?: string;
  track?: string;
}): Promise<MusicAnalyticsResponse> {
  const qs = new URLSearchParams({ range: params.range });
  if (params.cursor) qs.set("cursor", params.cursor);
  if (params.limit) qs.set("limit", String(params.limit));
  if (params.q?.trim()) qs.set("q", params.q.trim());
  if (params.artist?.trim()) qs.set("artist", params.artist.trim());
  if (params.album?.trim()) qs.set("album", params.album.trim());
  if (params.track?.trim()) qs.set("track", params.track.trim());
  return apiFetch(`/api/v1/music?${qs.toString()}`);
}

export function fetchItemDetail(id: string): Promise<ItemDetailResponse> {
  return apiFetch(`/api/v1/items/${encodeURIComponent(id)}`);
}

export function fetchItemSuggestion(
  id: string,
): Promise<ItemSuggestionResponse> {
  return apiFetch(`/api/items/${encodeURIComponent(id)}/suggest`);
}

export function searchMedia(
  kind: MediaKind,
  query: string,
): Promise<SearchResponse> {
  const qs = new URLSearchParams({ kind, q: query });
  return apiFetch(`/api/search?${qs.toString()}`);
}

export type CreateLogPayload = {
  itemId?: string;
  item?: {
    kind: MediaKind;
    provider: MediaProvider;
    externalId?: string;
    title: string;
    subtitle?: string | null;
    year?: number | null;
    posterUrl?: string | null;
    runtimeMinutes?: number | null;
    pageCount?: number | null;
    episodeCount?: number | null;
    metadata?: Record<string, unknown> | null;
  };
  loggedAt?: number;
  loggedDate?: string;
  completed?: boolean;
  durationMinutes?: number | null;
  progressPercent?: number | null;
  season?: number | null;
  epStart?: number | null;
  epEnd?: number | null;
  baselineBeforeStart?: boolean;
  baselineEpisodes?: number | null;
  pageStart?: number | null;
  pageEnd?: number | null;
  pagesRead?: number | null;
  rating?: number | null;
  note?: string | null;
  tags?: string[];
};

export function createLog(
  payload: CreateLogPayload,
): Promise<ConsumptionLogWithItem> {
  return apiFetch("/api/logs", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateLog(
  id: string,
  payload: Omit<CreateLogPayload, "itemId" | "item">,
): Promise<ConsumptionLogWithItem> {
  return apiFetch(`/api/logs/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function deleteLog(id: string): Promise<{ ok: true; id: string }> {
  return apiFetch(`/api/logs/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function updateMediaItem(
  id: string,
  payload: Partial<{
    title: string;
    subtitle: string | null;
    year: number | null;
    posterUrl: string | null;
    runtimeMinutes: number | null;
    pageCount: number | null;
    episodeCount: number | null;
    baselineEpisodes: number | null;
    baselineSeason: number | null;
    baselineEpisode: number | null;
    ignored: boolean;
    resetFields: OverrideResetField[];
    resetAll: boolean;
  }>,
): Promise<MediaItem> {
  return apiFetch(`/api/items/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export type IgnoreMediaItemPayload = {
  itemId?: string;
  item?: CreateLogPayload["item"];
  gameSync?: {
    platform: GameSyncPlatform;
    externalGameId: string;
  };
};

export function fetchIgnoredItems(): Promise<IgnoredItemsResponse> {
  return apiFetch("/api/ignored-items");
}

export function ignoreMediaItem(
  payload: IgnoreMediaItemPayload,
): Promise<{ item: MediaItem }> {
  return apiFetch("/api/ignored-items", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function unignoreMediaItem(id: string): Promise<{ item: MediaItem }> {
  return apiFetch(`/api/ignored-items/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export async function uploadMediaItemPoster(
  id: string,
  file: File,
): Promise<MediaItem> {
  const response = await fetch(
    `/api/items/${encodeURIComponent(id)}/poster`,
    {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": file.type || "application/octet-stream",
      },
      body: file,
    },
  );
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as {
      error?: string;
      message?: string;
    };
    throw new ApiError(
      response.status,
      body.error || body.message || `Upload failed (${response.status})`,
    );
  }
  return (await response.json()) as MediaItem;
}

export function fetchSettings(): Promise<{
  profile: ProfileSettings;
  providers: ProviderHealthEntry[];
  ignoredCount: number;
  instance: InstanceInfo;
}> {
  return apiFetch("/api/settings");
}

export function updateSettings(
  patch: Partial<ProfileSettings>,
): Promise<{ profile: ProfileSettings }> {
  return apiFetch("/api/settings", {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
}

export function fetchTokens(): Promise<{ tokens: ApiTokenSummary[] }> {
  return apiFetch("/api/tokens");
}

export function createToken(payload: {
  label: string;
  scope: TokenScope;
}): Promise<CreateTokenResponse> {
  return apiFetch("/api/tokens", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function revokeToken(id: string): Promise<{ ok: true; id: string }> {
  return apiFetch(`/api/tokens/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function fetchSyncStatus(): Promise<GameSyncStatusResponse> {
  return apiFetch("/api/sync/status");
}

export function triggerSteamSync(): Promise<{
  result: SyncRunResult;
  status: GameSyncStatusResponse["steam"];
}> {
  return apiFetch("/api/sync/steam", { method: "POST" });
}

export function triggerEpicSync(): Promise<{
  result: SyncRunResult;
  status: GameSyncStatusResponse["epic"];
}> {
  return apiFetch("/api/sync/epic", { method: "POST" });
}

export function connectEpic(authorizationCode: string): Promise<{
  ok: true;
  epic: {
    connected: boolean;
    accountId: string | null;
    needsReconnect: boolean;
    authorizeUrl: string;
  };
}> {
  return apiFetch("/api/epic/connect", {
    method: "POST",
    body: JSON.stringify({ authorizationCode }),
  });
}

export function disconnectEpic(): Promise<{ ok: true }> {
  return apiFetch("/api/epic/connect", { method: "DELETE" });
}

export function importSpotifyFiles(
  files: unknown[][],
): Promise<SpotifyImportSummary> {
  return apiFetch("/api/import/spotify", {
    method: "POST",
    body: JSON.stringify({ files }),
  });
}
