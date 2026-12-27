export const MEDIA_KINDS = ["movie", "tv", "anime", "game", "book"] as const;
export type MediaKind = (typeof MEDIA_KINDS)[number];

export const LIBRARY_SECTIONS = [
  "movie",
  "tv",
  "anime",
  "game",
  "book",
  "music",
] as const;
export type LibrarySection = (typeof LIBRARY_SECTIONS)[number];

export const LIBRARY_SORTS = [
  "recent",
  "time",
  "rating",
  "logs",
  "title",
] as const;
export type LibrarySort = (typeof LIBRARY_SORTS)[number];

export const MEDIA_PROVIDERS = [
  "tmdb",
  "anilist",
  "igdb",
  "openlibrary",
  "manual",
] as const;
export type MediaProvider = (typeof MEDIA_PROVIDERS)[number];

export const LOG_SOURCES = ["manual", "steam", "epic", "webhook"] as const;
export type LogSource = (typeof LOG_SOURCES)[number];

export const GAME_SYNC_PLATFORMS = ["steam", "epic"] as const;
export type GameSyncPlatform = (typeof GAME_SYNC_PLATFORMS)[number];

export const MUSIC_SOURCES = [
  "listenbrainz",
  "spotify_import",
  "lbz_import",
] as const;
export type MusicSource = (typeof MUSIC_SOURCES)[number];

export const ARTWORK_STATUSES = ["found", "miss"] as const;
export type ArtworkStatus = (typeof ARTWORK_STATUSES)[number];

export const TOKEN_SCOPES = ["read", "scrobble"] as const;
export type TokenScope = (typeof TOKEN_SCOPES)[number];

export const TIME_RANGES = ["7d", "30d", "90d", "1y", "all"] as const;
export type TimeRange = (typeof TIME_RANGES)[number];

export type AuthStatusResponse = {
  authenticated: boolean;
};

export type HealthResponse = {
  ok: true;
  db: "ok";
  uptimeSec: number;
};

export type ApiTokenSummary = {
  id: string;
  label: string;
  scope: TokenScope;
  tokenPrefix: string;
  createdAt: number;
  lastUsedAt: number | null;
  revokedAt: number | null;
};

export type MediaItemOverrides = {
  title?: string;
  subtitle?: string | null;
  year?: number | null;
  posterUrl?: string | null;
  localPoster?: string | null;
  runtimeMinutes?: number | null;
  pageCount?: number | null;
  episodeCount?: number | null;
};

export type MediaItemUpstream = {
  title: string;
  subtitle: string | null;
  year: number | null;
  posterUrl: string | null;
  runtimeMinutes: number | null;
  pageCount: number | null;
  episodeCount: number | null;
};

export type MediaItem = {
  id: string;
  kind: MediaKind;
  provider: MediaProvider;
  externalId: string;
  title: string;
  subtitle: string | null;
  year: number | null;
  posterUrl: string | null;
  localPoster: string | null;
  runtimeMinutes: number | null;
  pageCount: number | null;
  episodeCount: number | null;
  baselineEpisodes: number | null;
  baselineSeason: number | null;
  baselineEpisode: number | null;
  externalUrl: string | null;
  metadata: Record<string, unknown> | null;
  overrides: MediaItemOverrides | null;
  ignored: boolean;
  createdAt: number;
  updatedAt: number;
};

export type ConsumptionLog = {
  id: string;
  itemId: string;
  kind: MediaKind;
  loggedAt: number;
  loggedDate: string;
  durationMinutes: number | null;
  progressPercent: number | null;
  season: number | null;
  epStart: number | null;
  epEnd: number | null;
  pageStart: number | null;
  pageEnd: number | null;
  pagesRead: number | null;
  rating: number | null;
  note: string | null;
  tags: string[];
  source: LogSource;
  createdAt: number;
  updatedAt: number;
};

export type ConsumptionLogWithItem = ConsumptionLog & {
  item: MediaItem;
};

export type SearchResultItem = {
  source: "local" | "provider";
  itemId: string | null;
  kind: MediaKind;
  provider: MediaProvider;
  externalId: string;
  title: string;
  subtitle: string | null;
  year: number | null;
  posterUrl: string | null;
  runtimeMinutes: number | null;
  pageCount: number | null;
  episodeCount: number | null;
  baselineEpisodes?: number | null;
  baselineSeason?: number | null;
  baselineEpisode?: number | null;
  ignored?: boolean;
  metadata: Record<string, unknown> | null;
};

export type SearchResponse = {
  kind: MediaKind;
  query: string;
  results: SearchResultItem[];
  providerConfigured: boolean;
  providerError: string | null;
};

export type ItemSuggestionResponse = {
  itemId: string;
  kind: MediaKind;
  lastLoggedAt: number | null;
  lastLoggedDate: string | null;
  baselineEpisodes: number | null;
  baselineSeason: number | null;
  baselineEpisode: number | null;
  suggestion: {
    runtimeMinutes?: number | null;
    lastProgressPercent?: number | null;
    season?: number | null;
    epStart?: number | null;
    epEnd?: number | null;
    durationMinutes?: number | null;
    pageStart?: number | null;
    pageCount?: number | null;
  };
};

export type ProfileSettings = {
  displayName: string;
  username: string;
  bio: string;
  timezone: string;
  hideIgnoredItems: boolean;
  visibleLibraries: LibrarySection[];
};

export type IgnoredMediaItemSummary = {
  item: MediaItem;
  logCount: number;
  lastLoggedAt: number | null;
};

export type TrackedGameCandidate = {
  platform: GameSyncPlatform;
  externalGameId: string;
  itemId: string | null;
  gameName: string;
  playtimeMinutes: number;
  lastPlayedAt: number | null;
};

export type IgnoredItemsResponse = {
  items: IgnoredMediaItemSummary[];
  trackedGames: TrackedGameCandidate[];
};

export type ProviderHealthEntry = {
  provider: Exclude<MediaProvider, "manual">;
  label: string;
  kinds: MediaKind[];
  configured: boolean;
  note?: string;
};

export type InstanceInfo = {
  version: string;
  mediaItemsCount: number;
  consumptionLogsCount: number;
  musicListensCount: number;
  activeTokensCount: number;
};

export type MusicNowPlayingInfo = {
  trackName: string;
  artistName: string;
  albumName: string | null;
  durationMs: number | null;
  artUrl: string | null;
  updatedAt: number;
  expiresAt: number;
};

export type GameNowPlayingInfo = {
  platform: GameSyncPlatform;
  externalGameId: string | null;
  itemId: string | null;
  gameName: string;
  posterUrl: string | null;
  externalUrl: string | null;
  startedAt: number | null;
  updatedAt: number;
};

export type NowPlayingResponse = {
  music: MusicNowPlayingInfo | null;
  game: GameNowPlayingInfo | null;
};

export type OverviewKpis = {
  movies: { count: number; totalMinutes: number };
  tv: { episodes: number; logCount: number; totalMinutes: number };
  anime: { episodes: number; logCount: number; totalMinutes: number };
  games: { totalMinutes: number; sessions: number };
  books: { pagesRead: number; logCount: number };
  music: { scrobbles: number; estimatedMinutes: number };
};

/** Daily time spent (in minutes) per media kind. */
export type DailyActivityPoint = {
  date: string;
  movie: number;
  tv: number;
  anime: number;
  game: number;
  book: number;
  music: number;
  total: number;
};

export type TopGameStat = {
  item: MediaItem;
  totalMinutes: number;
  sessions: number;
  lastPlayedAt: number;
};

export type MusicListenItem = {
  id: string;
  listenedAt: number;
  listenedDate: string;
  trackName: string;
  artistName: string;
  albumName: string | null;
  durationMs: number | null;
  recordingMbid: string | null;
  releaseMbid: string | null;
  artistMbid: string | null;
  artUrl: string | null;
  source: MusicSource;
};

export type RankedMusicStat = {
  name: string;
  artistName?: string;
  artUrl?: string | null;
  plays: number;
};

export type OverviewResponse = {
  range: TimeRange;
  profile: ProfileSettings;
  nowPlaying: MusicNowPlayingInfo | null;
  gameNowPlaying: GameNowPlayingInfo | null;
  kpis: OverviewKpis;
  dailyActivity: DailyActivityPoint[];
  recentLogs: ConsumptionLogWithItem[];
  topGames: TopGameStat[];
  musicSnapshot: {
    recentListens: MusicListenItem[];
    topArtists: RankedMusicStat[];
    topTracks: RankedMusicStat[];
    topAlbums: RankedMusicStat[];
  };
};

export type DiaryDayGroup = {
  date: string;
  entries: ConsumptionLogWithItem[];
};

export type DiaryResponse = {
  days: DiaryDayGroup[];
  availableTags: string[];
  nextCursor: string | null;
  totalCount: number;
};

export type LibraryItemSummary = {
  item: MediaItem;
  logCount: number;
  totalMinutes: number;
  totalEpisodes: number;
  totalPages: number;
  averageRating: number | null;
  ratingCount: number;
  noteCount: number;
  latestUnit: string | null;
  lastLoggedAt: number | null;
  lastLoggedDate: string | null;
  tags: string[];
  storeLifetimeMinutes: number | null;
};

export type LibrarySummary = {
  totalItems: number;
  totalLogs: number;
  totalMinutes: number;
  totalEpisodes: number;
  totalPages: number;
  notesCount: number;
  ratedCount: number;
  averageRating: number | null;
};

export type LibraryResponse = {
  kind: MediaKind;
  summary: LibrarySummary;
  availableTags: string[];
  items: LibraryItemSummary[];
};

export type GameLifetimeReference = {
  platform: GameSyncPlatform;
  externalGameId: string;
  playtimeMinutes: number;
  lastPlayedAt: number | null;
  syncedAt: number;
};

export type EpisodeLifetimeReference = {
  baselineEpisodes: number | null;
  baselineSeason: number | null;
  baselineEpisode: number | null;
  totalEpisodes: number | null;
  estimatedMinutes: number | null;
};

export type ItemDetailTotals = {
  logCount: number;
  totalMinutes: number;
  totalEpisodes: number;
  totalPages: number;
  averageRating: number | null;
  ratingCount: number;
  firstLoggedAt: number | null;
  lastLoggedAt: number | null;
};

export type ItemDetailResponse = {
  item: MediaItem;
  upstream: MediaItemUpstream;
  totals: ItemDetailTotals;
  storeLifetime: GameLifetimeReference[];
  episodeLifetime: EpisodeLifetimeReference | null;
  logs: ConsumptionLog[];
};

export type ExportSnapshotResponse = {
  version: 1;
  exportedAt: string;
  profile: ProfileSettings;
  mediaItems: MediaItem[];
  consumptionLogs: ConsumptionLog[];
  musicListens: MusicListenItem[];
};

export type CreateTokenResponse = {
  token: ApiTokenSummary;
  rawToken: string;
};

export type SyncRunResult = {
  platform: GameSyncPlatform;
  baselineCount: number;
  updatedCount: number;
  sessionsCreated: number;
  sessionsCoalesced: number;
  totalDeltaMinutes: number;
  syncedAt: number;
};

export type GameSyncStatusResponse = {
  intervalMinutes: number;
  steam: {
    configured: boolean;
    steamId: string | null;
    trackedGames: number;
    lastSyncedAt: number | null;
    lastError: string | null;
    nowPlaying: GameNowPlayingInfo | null;
  };
  epic: {
    connected: boolean;
    accountId: string | null;
    needsReconnect: boolean;
    authorizeUrl: string;
    trackedGames: number;
    lastSyncedAt: number | null;
    lastError: string | null;
  };
};

export type DailyMusicPoint = {
  date: string;
  plays: number;
};

export type MusicAnalyticsResponse = {
  range: TimeRange;
  nowPlaying: MusicNowPlayingInfo | null;
  totalListens: number;
  estimatedMinutes: number;
  dailyListens: DailyMusicPoint[];
  topArtists: RankedMusicStat[];
  topAlbums: RankedMusicStat[];
  topTracks: RankedMusicStat[];
  recentListens: MusicListenItem[];
  nextCursor: string | null;
};

export type SpotifyImportSummary = {
  imported: number;
  skippedDuplicates: number;
  skippedShort: number;
  skippedNonTrack: number;
};
