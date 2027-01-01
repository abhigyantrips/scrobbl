import {
  index,
  integer,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import type {
  ArtworkStatus,
  GameSyncPlatform,
  LogSource,
  MediaKind,
  MediaProvider,
  MusicSource,
  TokenScope,
} from "../../shared/types.js";

export const mediaItems = sqliteTable(
  "media_items",
  {
    id: text("id").primaryKey(),
    kind: text("kind").$type<MediaKind>().notNull(),
    provider: text("provider").$type<MediaProvider>().notNull(),
    externalId: text("external_id").notNull(),
    title: text("title").notNull(),
    subtitle: text("subtitle"),
    year: integer("year"),
    posterUrl: text("poster_url"),
    localPoster: text("local_poster"),
    runtimeMinutes: integer("runtime_minutes"),
    pageCount: integer("page_count"),
    episodeCount: integer("episode_count"),
    baselineEpisodes: integer("baseline_episodes"),
    baselineSeason: integer("baseline_season"),
    baselineEpisode: integer("baseline_episode"),
    metadataJson: text("metadata_json"),
    overridesJson: text("overrides_json"),
    ignored: integer("ignored", { mode: "boolean" }).notNull().default(false),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    uniqueIndex("media_items_provider_kind_external").on(
      t.provider,
      t.kind,
      t.externalId,
    ),
    index("media_items_kind_title").on(t.kind, t.title),
  ],
);

export const consumptionLogs = sqliteTable(
  "consumption_logs",
  {
    id: text("id").primaryKey(),
    itemId: text("item_id")
      .notNull()
      .references(() => mediaItems.id, { onDelete: "cascade" }),
    kind: text("kind").$type<MediaKind>().notNull(),
    loggedAt: integer("logged_at").notNull(),
    loggedDate: text("logged_date").notNull(),
    durationMinutes: integer("duration_minutes"),
    progressPercent: real("progress_percent"),
    season: integer("season"),
    epStart: integer("ep_start"),
    epEnd: integer("ep_end"),
    pageStart: integer("page_start"),
    pageEnd: integer("page_end"),
    pagesRead: integer("pages_read"),
    rating: real("rating"),
    note: text("note"),
    tagsJson: text("tags_json").notNull().default("[]"),
    source: text("source").$type<LogSource>().notNull().default("manual"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    index("consumption_logs_date_at").on(t.loggedDate, t.loggedAt),
    index("consumption_logs_kind_date").on(t.kind, t.loggedDate),
    index("consumption_logs_item_at").on(t.itemId, t.loggedAt),
  ],
);

export const gameSyncState = sqliteTable(
  "game_sync_state",
  {
    id: text("id").primaryKey(),
    platform: text("platform").$type<GameSyncPlatform>().notNull(),
    externalGameId: text("external_game_id").notNull(),
    itemId: text("item_id").references(() => mediaItems.id, {
      onDelete: "set null",
    }),
    gameName: text("game_name").notNull(),
    lastPlaytimeMinutes: integer("last_playtime_minutes").notNull(),
    lastPlayedAt: integer("last_played_at"),
    syncedAt: integer("synced_at").notNull(),
  },
  (t) => [
    uniqueIndex("game_sync_state_platform_external").on(
      t.platform,
      t.externalGameId,
    ),
    index("game_sync_state_item").on(t.itemId),
  ],
);

export const gameNowPlaying = sqliteTable("game_now_playing", {
  id: integer("id").primaryKey(),
  platform: text("platform").$type<GameSyncPlatform>().notNull(),
  externalGameId: text("external_game_id"),
  itemId: text("item_id").references(() => mediaItems.id, {
    onDelete: "set null",
  }),
  gameName: text("game_name").notNull(),
  posterUrl: text("poster_url"),
  startedAt: integer("started_at"),
  updatedAt: integer("updated_at").notNull(),
  active: integer("active", { mode: "boolean" }).notNull().default(false),
});

export const musicListens = sqliteTable(
  "music_listens",
  {
    id: text("id").primaryKey(),
    listenedAt: integer("listened_at").notNull(),
    listenedDate: text("listened_date").notNull(),
    trackName: text("track_name").notNull(),
    artistName: text("artist_name").notNull(),
    albumName: text("album_name"),
    durationMs: integer("duration_ms"),
    recordingMbid: text("recording_mbid"),
    releaseMbid: text("release_mbid"),
    artistMbid: text("artist_mbid"),
    source: text("source").$type<MusicSource>().notNull(),
    normKey: text("norm_key").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    index("music_listens_at").on(t.listenedAt),
    index("music_listens_date").on(t.listenedDate),
    index("music_listens_norm_at").on(t.normKey, t.listenedAt),
    index("music_listens_artist_date").on(t.artistName, t.listenedDate),
    index("music_listens_album_date").on(t.albumName, t.listenedDate),
  ],
);

export const musicNowPlaying = sqliteTable("music_now_playing", {
  id: integer("id").primaryKey(),
  trackName: text("track_name").notNull(),
  artistName: text("artist_name").notNull(),
  albumName: text("album_name"),
  durationMs: integer("duration_ms"),
  artUrl: text("art_url"),
  updatedAt: integer("updated_at").notNull(),
  expiresAt: integer("expires_at").notNull(),
});

export const artworkCache = sqliteTable("artwork_cache", {
  cacheKey: text("cache_key").primaryKey(),
  artUrl: text("art_url"),
  localFile: text("local_file"),
  status: text("status").$type<ArtworkStatus>().notNull(),
  fetchedAt: integer("fetched_at").notNull(),
});

export const apiTokens = sqliteTable(
  "api_tokens",
  {
    id: text("id").primaryKey(),
    label: text("label").notNull(),
    scope: text("scope").$type<TokenScope>().notNull(),
    tokenHash: text("token_hash").notNull(),
    tokenPrefix: text("token_prefix").notNull(),
    createdAt: integer("created_at").notNull(),
    lastUsedAt: integer("last_used_at"),
    revokedAt: integer("revoked_at"),
  },
  (t) => [uniqueIndex("api_tokens_hash").on(t.tokenHash)],
);

export const appSettings = sqliteTable("app_settings", {
  key: text("key").primaryKey(),
  valueJson: text("value_json").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export type MediaItemRow = typeof mediaItems.$inferSelect;
export type ConsumptionLogRow = typeof consumptionLogs.$inferSelect;
export type GameSyncStateRow = typeof gameSyncState.$inferSelect;
export type GameNowPlayingRow = typeof gameNowPlaying.$inferSelect;
export type MusicListenRow = typeof musicListens.$inferSelect;
export type MusicNowPlayingRow = typeof musicNowPlaying.$inferSelect;
export type ArtworkCacheRow = typeof artworkCache.$inferSelect;
export type ApiTokenRow = typeof apiTokens.$inferSelect;
export type AppSettingRow = typeof appSettings.$inferSelect;
