import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { defaultMigrationsFolder } from "../paths.js";
import type {
  ApiTokenSummary,
  ArtworkStatus,
  ConsumptionLogWithItem,
  DiaryResponse,
  ExportSnapshotResponse,
  GameSyncPlatform,
  IgnoredMediaItemSummary,
  ItemDetailResponse,
  ItemSuggestionResponse,
  LibraryResponse,
  LibrarySort,
  MediaItem,
  MediaKind,
  MediaProvider,
  MusicAnalyticsResponse,
  MusicListenItem,
  MusicSource,
  NowPlayingResponse,
  OverviewResponse,
  ProfileSettings,
  TimeRange,
  TokenScope,
  TrackedGameCandidate,
} from "../../shared/types.js";
import type {
  CreateConsumptionLogInput,
  DiaryFilterOptions,
  UpdateMediaItemPatch,
  UpsertMediaItemInput,
} from "./mappers.js";
import { AnalyticsRepository } from "./repositories/analytics.js";
import { GameSyncRepository } from "./repositories/game-sync.js";
import { LogsRepository } from "./repositories/logs.js";
import { MediaRepository } from "./repositories/media.js";
import { MusicRepository } from "./repositories/music.js";
import { SettingsRepository } from "./repositories/settings.js";
import * as schema from "./schema.js";
import type { DbContext, ScrobblDrizzleDb } from "./types.js";

export class ScrobblDatabase {
  readonly sqlite: Database.Database;
  readonly db: ScrobblDrizzleDb;
  readonly settings: SettingsRepository;
  readonly media: MediaRepository;
  readonly logs: LogsRepository;
  readonly gameSync: GameSyncRepository;
  readonly music: MusicRepository;
  readonly analytics: AnalyticsRepository;

  constructor(
    databasePath: string,
    migrationsFolder = defaultMigrationsFolder(),
  ) {
    mkdirSync(dirname(resolve(databasePath)), { recursive: true });
    this.sqlite = new Database(databasePath, { timeout: 5000 });
    this.sqlite.pragma("foreign_keys = ON");
    this.sqlite.pragma("busy_timeout = 5000");
    this.sqlite.pragma("cache_size = -8000");
    this.sqlite.pragma("journal_mode = WAL");
    this.sqlite.pragma("synchronous = FULL");
    this.db = drizzle(this.sqlite, { schema });
    migrate(this.db, { migrationsFolder });

    const ctx: DbContext = { sqlite: this.sqlite, db: this.db };
    this.settings = new SettingsRepository(ctx);
    this.media = new MediaRepository(ctx);
    this.logs = new LogsRepository(ctx, this.media);
    this.gameSync = new GameSyncRepository(ctx);
    this.music = new MusicRepository(ctx, this.settings);
    this.analytics = new AnalyticsRepository(
      ctx,
      this.settings,
      this.media,
      this.music,
    );
  }

  ping(): boolean {
    const row = this.sqlite.prepare("SELECT 1 AS ok").get() as
      | { ok: number }
      | undefined;
    return row?.ok === 1;
  }

  // Settings & tokens
  findActiveTokenByHash(tokenHash: string): schema.ApiTokenRow | undefined {
    return this.settings.findActiveTokenByHash(tokenHash);
  }

  touchTokenLastUsed(id: string, now?: number): void {
    this.settings.touchTokenLastUsed(id, now);
  }

  getSetting<T = unknown>(key: string): T | null {
    return this.settings.getSetting<T>(key);
  }

  setSetting(key: string, value: unknown, now?: number): void {
    this.settings.setSetting(key, value, now);
  }

  deleteSetting(key: string): void {
    this.settings.deleteSetting(key);
  }

  listApiTokens(): ApiTokenSummary[] {
    return this.settings.listApiTokens();
  }

  createApiTokenRecord(
    input: {
      label: string;
      scope: TokenScope;
      tokenHash: string;
      tokenPrefix: string;
    },
    now?: number,
  ): ApiTokenSummary {
    return this.settings.createApiTokenRecord(input, now);
  }

  revokeApiToken(id: string, now?: number): boolean {
    return this.settings.revokeApiToken(id, now);
  }

  getProfileSettings(defaultTimezone?: string): ProfileSettings {
    return this.settings.getProfileSettings(defaultTimezone);
  }

  updateProfileSettings(
    patch: Partial<ProfileSettings>,
    defaultTimezone?: string,
    now?: number,
  ): ProfileSettings {
    return this.settings.updateProfileSettings(patch, defaultTimezone, now);
  }

  getInstanceCounts() {
    return this.settings.getInstanceCounts();
  }

  // Media items
  getMediaItemById(id: string): MediaItem | null {
    return this.media.getMediaItemById(id);
  }

  findMediaItemByExternal(
    provider: MediaProvider,
    kind: MediaKind,
    externalId: string,
  ): MediaItem | null {
    return this.media.findMediaItemByExternal(provider, kind, externalId);
  }

  searchLocalMediaItems(
    kind: MediaKind,
    query: string,
    limit?: number,
  ): MediaItem[] {
    return this.media.searchLocalMediaItems(kind, query, limit);
  }

  upsertMediaItem(input: UpsertMediaItemInput, now?: number): MediaItem {
    return this.media.upsertMediaItem(input, now);
  }

  applyMediaItemOverrides(
    id: string,
    patch: UpdateMediaItemPatch,
    now?: number,
  ): { item: MediaItem; removedLocalPoster: string | null } | null {
    return this.media.applyMediaItemOverrides(id, patch, now);
  }

  updateMediaItem(
    id: string,
    patch: UpdateMediaItemPatch,
    now?: number,
  ): MediaItem | null {
    return this.media.updateMediaItem(id, patch, now);
  }

  setMediaItemIgnored(
    id: string,
    ignored: boolean,
    now?: number,
  ): MediaItem | null {
    return this.media.setMediaItemIgnored(id, ignored, now);
  }

  countIgnoredMediaItems(): number {
    return this.media.countIgnoredMediaItems();
  }

  listIgnoredMediaItems(): IgnoredMediaItemSummary[] {
    return this.media.listIgnoredMediaItems();
  }

  listUnignoredGameSyncStates(): TrackedGameCandidate[] {
    return this.media.listUnignoredGameSyncStates();
  }

  findMediaItemBySteamAppId(appId: string): MediaItem | null {
    return this.media.findMediaItemBySteamAppId(appId);
  }

  findMediaItemByEpicArtifactId(artifactId: string): MediaItem | null {
    return this.media.findMediaItemByEpicArtifactId(artifactId);
  }

  setMediaItemBaseline(
    id: string,
    baseline: {
      baselineEpisodes: number | null;
      baselineSeason: number | null;
      baselineEpisode: number | null;
    },
    now?: number,
  ): MediaItem | null {
    return this.media.setMediaItemBaseline(id, baseline, now);
  }

  listAniListItemsMissingRuntime(): Array<{ id: string; externalId: string }> {
    return this.media.listAniListItemsMissingRuntime();
  }

  backfillItemRuntimeAndLogs(
    id: string,
    runtimeMinutes: number,
    now?: number,
  ): MediaItem | null {
    return this.media.backfillItemRuntimeAndLogs(id, runtimeMinutes, now);
  }

  listIgdbItemsMissingUrl(): Array<{ id: string; externalId: string }> {
    return this.media.listIgdbItemsMissingUrl();
  }

  mergeMediaItemMetadata(
    id: string,
    patch: Record<string, unknown>,
    now?: number,
  ): MediaItem | null {
    return this.media.mergeMediaItemMetadata(id, patch, now);
  }

  setItemLocalPoster(
    id: string,
    filename: string,
    now?: number,
  ): { item: MediaItem; removedLocalPoster: string | null } | null {
    return this.media.setItemLocalPoster(id, filename, now);
  }

  // Consumption logs, diary, library, item detail
  createConsumptionLog(
    input: CreateConsumptionLogInput,
    now?: number,
  ): ConsumptionLogWithItem {
    return this.logs.createConsumptionLog(input, now);
  }

  getConsumptionLogById(id: string): ConsumptionLogWithItem | null {
    return this.logs.getConsumptionLogById(id);
  }

  updateConsumptionLog(
    id: string,
    patch: Partial<{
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
    }>,
    now?: number,
  ): ConsumptionLogWithItem | null {
    return this.logs.updateConsumptionLog(id, patch, now);
  }

  deleteConsumptionLog(id: string): boolean {
    return this.logs.deleteConsumptionLog(id);
  }

  getItemSuggestion(itemId: string): ItemSuggestionResponse | null {
    return this.logs.getItemSuggestion(itemId);
  }

  getDiary(filters: DiaryFilterOptions): DiaryResponse {
    return this.logs.getDiary(filters);
  }

  getLibrary(
    kind: MediaKind,
    options?: {
      q?: string;
      tag?: string;
      sort?: LibrarySort;
      excludeIgnored?: boolean;
    },
  ): LibraryResponse {
    return this.logs.getLibrary(kind, options);
  }

  getItemDetail(itemId: string): ItemDetailResponse | null {
    return this.logs.getItemDetail(itemId);
  }

  getRecentLogsForFeed(
    limit?: number,
    options?: { excludeIgnored?: boolean },
  ): ConsumptionLogWithItem[] {
    return this.logs.getRecentLogsForFeed(limit, options);
  }

  // Analytics, now playing & export
  getNowPlaying(
    now?: number,
    options?: { excludeIgnored?: boolean },
  ): NowPlayingResponse {
    return this.analytics.getNowPlaying(now, options);
  }

  getOverview(
    range: TimeRange,
    defaultTimezone?: string,
    now?: number,
    options?: { excludeIgnored?: boolean },
  ): OverviewResponse {
    return this.analytics.getOverview(range, defaultTimezone, now, options);
  }

  getExportSnapshot(defaultTimezone?: string): ExportSnapshotResponse {
    return this.analytics.getExportSnapshot(defaultTimezone);
  }

  // Game sync
  getGameSyncState(
    platform: GameSyncPlatform,
    externalGameId: string,
  ): schema.GameSyncStateRow | undefined {
    return this.gameSync.getGameSyncState(platform, externalGameId);
  }

  listGameSyncStates(platform: GameSyncPlatform): schema.GameSyncStateRow[] {
    return this.gameSync.listGameSyncStates(platform);
  }

  countGameSyncStates(platform: GameSyncPlatform): number {
    return this.gameSync.countGameSyncStates(platform);
  }

  getLatestGameSyncTimestamp(platform: GameSyncPlatform): number | null {
    return this.gameSync.getLatestGameSyncTimestamp(platform);
  }

  upsertGameSyncState(input: {
    platform: GameSyncPlatform;
    externalGameId: string;
    itemId: string | null;
    gameName: string;
    lastPlaytimeMinutes: number;
    lastPlayedAt: number | null;
    syncedAt: number;
  }): schema.GameSyncStateRow {
    return this.gameSync.upsertGameSyncState(input);
  }

  findRecentAutoSyncedLog(
    itemId: string,
    source: GameSyncPlatform,
    minUpdatedAt: number,
  ): schema.ConsumptionLogRow | undefined {
    return this.gameSync.findRecentAutoSyncedLog(itemId, source, minUpdatedAt);
  }

  getRawGameNowPlaying(): schema.GameNowPlayingRow | undefined {
    return this.gameSync.getRawGameNowPlaying();
  }

  setGameNowPlaying(input: {
    platform: GameSyncPlatform;
    externalGameId: string | null;
    itemId: string | null;
    gameName: string;
    posterUrl: string | null;
    startedAt: number | null;
    updatedAt: number;
    active: boolean;
  }): void {
    this.gameSync.setGameNowPlaying(input);
  }

  // Music & artwork
  lookupArtworkUrl(
    artistName: string,
    albumName: string | null,
    releaseMbid: string | null,
  ): string | null {
    return this.music.lookupArtworkUrl(artistName, albumName, releaseMbid);
  }

  hasDuplicateListen(
    normKey: string,
    listenedAt: number,
    windowMs?: number,
  ): boolean {
    return this.music.hasDuplicateListen(normKey, listenedAt, windowMs);
  }

  insertMusicListenIfUnique(
    input: {
      listenedAt: number;
      listenedDate: string;
      trackName: string;
      artistName: string;
      albumName: string | null;
      durationMs: number | null;
      recordingMbid: string | null;
      releaseMbid: string | null;
      artistMbid: string | null;
      source: MusicSource;
    },
    windowMs?: number,
    now?: number,
  ): { inserted: boolean; id?: string; normKey: string } {
    return this.music.insertMusicListenIfUnique(input, windowMs, now);
  }

  insertMusicListensBatch(
    items: Array<{
      listenedAt: number;
      listenedDate: string;
      trackName: string;
      artistName: string;
      albumName: string | null;
      durationMs: number | null;
      recordingMbid: string | null;
      releaseMbid: string | null;
      artistMbid: string | null;
      source: MusicSource;
    }>,
    windowMs?: number,
    now?: number,
  ): { inserted: number; skippedDuplicates: number } {
    return this.music.insertMusicListensBatch(items, windowMs, now);
  }

  setMusicNowPlaying(input: {
    trackName: string;
    artistName: string;
    albumName: string | null;
    durationMs: number | null;
    artUrl: string | null;
    updatedAt: number;
    expiresAt: number;
  }): void {
    this.music.setMusicNowPlaying(input);
  }

  clearMusicNowPlayingIfMatching(normKey: string): void {
    this.music.clearMusicNowPlayingIfMatching(normKey);
  }

  updateMusicNowPlayingArtIfMatching(
    artistName: string,
    albumName: string | null,
    artUrl: string,
  ): void {
    this.music.updateMusicNowPlayingArtIfMatching(artistName, albumName, artUrl);
  }

  getArtworkCache(cacheKey: string): schema.ArtworkCacheRow | undefined {
    return this.music.getArtworkCache(cacheKey);
  }

  setArtworkCache(entry: {
    cacheKey: string;
    artUrl: string | null;
    localFile?: string | null;
    status: ArtworkStatus;
    fetchedAt: number;
  }): void {
    this.music.setArtworkCache(entry);
  }

  clearArtworkMissCache(): number {
    return this.music.clearArtworkMissCache();
  }

  getListenBrainzListens(options: {
    count: number;
    maxTsSec?: number;
    minTsSec?: number;
  }): MusicListenItem[] {
    return this.music.getListenBrainzListens(options);
  }

  getMusicAnalytics(
    range: TimeRange,
    defaultTimezone?: string,
    options?: {
      cursor?: string;
      limit: number;
      q?: string;
      artist?: string;
      album?: string;
      track?: string;
    },
    now?: number,
  ): MusicAnalyticsResponse {
    return this.music.getMusicAnalytics(range, defaultTimezone, options, now);
  }

  close(): void {
    this.sqlite.close();
  }
}
