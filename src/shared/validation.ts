import { z } from "zod";
import {
  GAME_SYNC_PLATFORMS,
  LIBRARY_SECTIONS,
  LIBRARY_SORTS,
  MEDIA_KINDS,
  MEDIA_PROVIDERS,
  TIME_RANGES,
  TOKEN_SCOPES,
} from "./types.js";

export const loginSchema = z.object({
  password: z.string().min(1, "Password is required").max(1000),
});

export const mediaKindSchema = z.enum(MEDIA_KINDS);
export const librarySectionSchema = z.enum(LIBRARY_SECTIONS);
export const librarySortSchema = z.enum(LIBRARY_SORTS);
export const mediaProviderSchema = z.enum(MEDIA_PROVIDERS);
export const timeRangeSchema = z.enum(TIME_RANGES);
export const tokenScopeSchema = z.enum(TOKEN_SCOPES);

export const dateStringSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must use YYYY-MM-DD format");

export const createTokenSchema = z.object({
  label: z.string().trim().min(1, "Label is required").max(80),
  scope: tokenScopeSchema,
});

export const ratingSchema = z
  .number()
  .min(0.5)
  .max(10)
  .refine((value) => Math.round(value * 2) === value * 2, {
    message: "Rating must be in 0.5 increments",
  });

export const tagSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1)
  .max(40)
  .regex(/^[a-z0-9][a-z0-9_-]*$/, "Tags may use letters, numbers, - and _");

export const tagsArraySchema = z
  .array(tagSchema)
  .max(20)
  .transform((tags) => Array.from(new Set(tags)));

export const optionalPosterUrlSchema = z
  .string()
  .trim()
  .url("Poster URL must be a valid URL")
  .refine(
    (url) => url.startsWith("https://") || url.startsWith("http://"),
    "Poster URL must use http or https",
  )
  .nullable()
  .optional();

export const mediaItemInputSchema = z.object({
  kind: mediaKindSchema,
  provider: mediaProviderSchema.default("manual"),
  externalId: z.string().trim().min(1).max(200).optional(),
  title: z.string().trim().min(1, "Title is required").max(300),
  subtitle: z.string().trim().max(300).nullable().optional(),
  year: z.number().int().min(1400).max(2200).nullable().optional(),
  posterUrl: optionalPosterUrlSchema,
  runtimeMinutes: z.number().int().min(1).max(10_000).nullable().optional(),
  pageCount: z.number().int().min(1).max(100_000).nullable().optional(),
  episodeCount: z.number().int().min(1).max(100_000).nullable().optional(),
  metadata: z.record(z.string(), z.unknown()).nullable().optional(),
});

export const createLogSchema = z
  .object({
    itemId: z.string().trim().min(1).optional(),
    item: mediaItemInputSchema.optional(),
    loggedAt: z.number().int().min(0).optional(),
    loggedDate: dateStringSchema.optional(),
    completed: z.boolean().optional(),
    durationMinutes: z.number().int().min(1).max(10_000).nullable().optional(),
    progressPercent: z.number().gt(0).max(100).nullable().optional(),
    season: z.number().int().min(0).max(500).nullable().optional(),
    epStart: z.number().int().min(1).max(100_000).nullable().optional(),
    epEnd: z.number().int().min(1).max(100_000).nullable().optional(),
    baselineBeforeStart: z.boolean().optional(),
    baselineEpisodes: z.number().int().min(1).max(100_000).nullable().optional(),
    pageStart: z.number().int().min(1).max(100_000).nullable().optional(),
    pageEnd: z.number().int().min(1).max(100_000).nullable().optional(),
    pagesRead: z.number().int().min(1).max(100_000).nullable().optional(),
    rating: ratingSchema.nullable().optional(),
    note: z.string().trim().max(2000).nullable().optional(),
    tags: tagsArraySchema.optional(),
  })
  .refine((data) => Boolean(data.itemId || data.item), {
    message: "Either itemId or item is required",
  });

export const updateLogSchema = z.object({
  loggedAt: z.number().int().min(0).optional(),
  loggedDate: dateStringSchema.optional(),
  completed: z.boolean().optional(),
  durationMinutes: z.number().int().min(1).max(10_000).nullable().optional(),
  progressPercent: z.number().gt(0).max(100).nullable().optional(),
  season: z.number().int().min(0).max(500).nullable().optional(),
  epStart: z.number().int().min(1).max(100_000).nullable().optional(),
  epEnd: z.number().int().min(1).max(100_000).nullable().optional(),
  pageStart: z.number().int().min(1).max(100_000).nullable().optional(),
  pageEnd: z.number().int().min(1).max(100_000).nullable().optional(),
  pagesRead: z.number().int().min(1).max(100_000).nullable().optional(),
  rating: ratingSchema.nullable().optional(),
  note: z.string().trim().max(2000).nullable().optional(),
  tags: tagsArraySchema.optional(),
});

export const overrideResetFieldSchema = z.enum([
  "title",
  "subtitle",
  "year",
  "poster",
  "runtimeMinutes",
  "pageCount",
  "episodeCount",
]);

export type OverrideResetField = z.infer<typeof overrideResetFieldSchema>;

export const updateItemSchema = z.object({
  title: z.string().trim().min(1).max(300).optional(),
  subtitle: z.string().trim().max(300).nullable().optional(),
  year: z.number().int().min(1400).max(2200).nullable().optional(),
  posterUrl: optionalPosterUrlSchema,
  runtimeMinutes: z.number().int().min(1).max(10_000).nullable().optional(),
  pageCount: z.number().int().min(1).max(100_000).nullable().optional(),
  episodeCount: z.number().int().min(1).max(100_000).nullable().optional(),
  baselineEpisodes: z.number().int().min(1).max(100_000).nullable().optional(),
  baselineSeason: z.number().int().min(1).max(500).nullable().optional(),
  baselineEpisode: z.number().int().min(0).max(100_000).nullable().optional(),
  metadata: z.record(z.string(), z.unknown()).nullable().optional(),
  ignored: z.boolean().optional(),
  resetFields: z.array(overrideResetFieldSchema).max(10).optional(),
  resetAll: z.boolean().optional(),
});

export const ignoreItemSchema = z
  .object({
    itemId: z.string().trim().min(1).optional(),
    item: mediaItemInputSchema.optional(),
    gameSync: z
      .object({
        platform: z.enum(GAME_SYNC_PLATFORMS),
        externalGameId: z.string().trim().min(1).max(200),
      })
      .optional(),
  })
  .refine((data) => Boolean(data.itemId || data.item || data.gameSync), {
    message: "Either itemId, item, or gameSync is required",
  });

export const searchQuerySchema = z.object({
  kind: mediaKindSchema,
  q: z.string().trim().min(1, "Search query is required").max(200),
});

export const overviewQuerySchema = z.object({
  range: timeRangeSchema.default("30d"),
});

export const diaryQuerySchema = z.object({
  kind: z.enum(["all", ...MEDIA_KINDS]).default("all"),
  tag: tagSchema.optional(),
  q: z.string().trim().max(200).optional(),
  from: dateStringSchema.optional(),
  to: dateStringSchema.optional(),
  cursor: z.string().trim().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(40),
});

export const libraryQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  tag: tagSchema.optional(),
  sort: librarySortSchema.default("recent"),
});

export const updateSettingsSchema = z.object({
  displayName: z.string().trim().min(1).max(80).optional(),
  username: z
    .string()
    .trim()
    .min(1)
    .max(40)
    .regex(/^[a-zA-Z0-9._-]+$/, "Username may use letters, numbers, ., _ and -")
    .optional(),
  bio: z.string().trim().max(300).optional(),
  timezone: z.string().trim().min(1).max(80).optional(),
  hideIgnoredItems: z.boolean().optional(),
  visibleLibraries: z
    .array(librarySectionSchema)
    .max(LIBRARY_SECTIONS.length)
    .transform((list) => Array.from(new Set(list)))
    .optional(),
});

export const epicConnectSchema = z.object({
  authorizationCode: z
    .string()
    .trim()
    .min(4, "Authorization code is required")
    .max(512),
});

export const gameSessionWebhookSchema = z.object({
  title: z.string().trim().min(1, "Game title is required").max(300),
  provider: mediaProviderSchema.default("manual"),
  externalId: z.string().trim().min(1).max(200).optional(),
  durationMinutes: z.number().int().min(1).max(10_000),
  loggedAt: z.number().int().min(0).optional(),
  loggedDate: dateStringSchema.optional(),
  source: z.enum(["manual", "steam", "epic", "webhook"]).default("webhook"),
  posterUrl: optionalPosterUrlSchema,
  year: z.number().int().min(1970).max(2200).nullable().optional(),
  metadata: z.record(z.string(), z.unknown()).nullable().optional(),
  rating: ratingSchema.nullable().optional(),
  note: z.string().trim().max(2000).nullable().optional(),
  tags: tagsArraySchema.optional(),
});

export const musicQuerySchema = z.object({
  range: timeRangeSchema.default("30d"),
  cursor: z.string().trim().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  q: z.string().trim().max(200).optional(),
  artist: z.string().trim().max(300).optional(),
  album: z.string().trim().max(300).optional(),
  track: z.string().trim().max(300).optional(),
});

export const listenBrainzTrackMetadataSchema = z.object({
  track_name: z.string().trim().min(1, "track_name is required").max(500),
  artist_name: z.string().trim().min(1, "artist_name is required").max(500),
  release_name: z.string().trim().max(500).nullable().optional(),
  additional_info: z
    .object({
      duration_ms: z.number().int().positive().max(86_400_000).optional(),
      duration: z.number().positive().max(86_400).optional(),
      recording_mbid: z.string().trim().max(100).optional(),
      release_mbid: z.string().trim().max(100).optional(),
      artist_mbids: z.array(z.string().trim().max(100)).optional(),
      artist_mbid: z.string().trim().max(100).optional(),
    })
    .passthrough()
    .optional(),
});

export const listenBrainzPayloadItemSchema = z.object({
  listened_at: z.number().int().positive().optional(),
  track_metadata: listenBrainzTrackMetadataSchema,
});

export const listenBrainzSubmitSchema = z.object({
  listen_type: z.enum(["single", "import", "playing_now"]),
  payload: z.array(listenBrainzPayloadItemSchema).min(1).max(1000),
});

export const listenBrainzListensQuerySchema = z.object({
  count: z.coerce.number().int().min(1).max(100).default(25),
  max_ts: z.coerce.number().int().positive().optional(),
  min_ts: z.coerce.number().int().positive().optional(),
});

export type CreateLogInput = z.infer<typeof createLogSchema>;
export type UpdateLogInput = z.infer<typeof updateLogSchema>;
export type UpdateItemInput = z.infer<typeof updateItemSchema>;
export type IgnoreItemInput = z.infer<typeof ignoreItemSchema>;
