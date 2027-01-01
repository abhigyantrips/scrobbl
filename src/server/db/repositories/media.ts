import { and, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type {
  GameSyncPlatform,
  IgnoredMediaItemSummary,
  MediaItem,
  MediaItemOverrides,
  MediaKind,
  MediaProvider,
  TrackedGameCandidate,
} from "../../../shared/types.js";
import {
  escapeLike,
  mapMediaItemRow,
  mapRawMediaItemRow,
  mergeMissingMetadata,
  parseJsonObject,
  parseOverridesJson,
  serializeOverrides,
  slugifyManualId,
  type RawMediaItemRow,
  type UpdateMediaItemPatch,
  type UpsertMediaItemInput,
} from "../mappers.js";
import * as schema from "../schema.js";
import type { DbContext } from "../types.js";

export class MediaRepository {
  constructor(private readonly ctx: DbContext) {}

  getMediaItemById(id: string): MediaItem | null {
    const row = this.ctx.db
      .select()
      .from(schema.mediaItems)
      .where(eq(schema.mediaItems.id, id))
      .get();
    return row ? mapMediaItemRow(row) : null;
  }

  findMediaItemByExternal(
    provider: MediaProvider,
    kind: MediaKind,
    externalId: string,
  ): MediaItem | null {
    const row = this.ctx.db
      .select()
      .from(schema.mediaItems)
      .where(
        and(
          eq(schema.mediaItems.provider, provider),
          eq(schema.mediaItems.kind, kind),
          eq(schema.mediaItems.externalId, externalId),
        ),
      )
      .get();
    return row ? mapMediaItemRow(row) : null;
  }

  searchLocalMediaItems(
    kind: MediaKind,
    query: string,
    limit = 10,
  ): MediaItem[] {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return [];
    const escaped = escapeLike(trimmed);
    const containsPattern = `%${escaped}%`;
    const prefixPattern = `${escaped}%`;

    const rows = this.ctx.sqlite
      .prepare(
        `
        SELECT *
        FROM media_items
        WHERE kind = ?
          AND (
            lower(title) LIKE ? ESCAPE '\\'
            OR lower(coalesce(json_extract(overrides_json, '$.title'), '')) LIKE ? ESCAPE '\\'
            OR lower(coalesce(subtitle, '')) LIKE ? ESCAPE '\\'
            OR lower(coalesce(json_extract(overrides_json, '$.subtitle'), '')) LIKE ? ESCAPE '\\'
          )
        ORDER BY
          CASE
            WHEN lower(coalesce(json_extract(overrides_json, '$.title'), title)) = ? THEN 0
            WHEN lower(title) = ? THEN 0
            WHEN lower(coalesce(json_extract(overrides_json, '$.title'), title)) LIKE ? ESCAPE '\\' THEN 1
            WHEN lower(title) LIKE ? ESCAPE '\\' THEN 1
            ELSE 2
          END,
          updated_at DESC
        LIMIT ?
        `,
      )
      .all(
        kind,
        containsPattern,
        containsPattern,
        containsPattern,
        containsPattern,
        trimmed,
        trimmed,
        prefixPattern,
        prefixPattern,
        limit,
      ) as RawMediaItemRow[];

    return rows.map(mapRawMediaItemRow);
  }

  upsertMediaItem(input: UpsertMediaItemInput, now = Date.now()): MediaItem {
    const externalId = input.externalId?.trim() || slugifyManualId(input.title);

    const existing = this.ctx.db
      .select()
      .from(schema.mediaItems)
      .where(
        and(
          eq(schema.mediaItems.provider, input.provider),
          eq(schema.mediaItems.kind, input.kind),
          eq(schema.mediaItems.externalId, externalId),
        ),
      )
      .get();

    if (existing) {
      // Only refresh upstream base columns — user overrides and local posters are preserved.
      const mergedMetadata = mergeMissingMetadata(
        parseJsonObject(existing.metadataJson),
        input.metadata,
      );
      const next = {
        title: input.title || existing.title,
        subtitle:
          input.subtitle !== undefined ? input.subtitle : existing.subtitle,
        year: input.year !== undefined ? input.year : existing.year,
        posterUrl: existing.posterUrl ?? (input.posterUrl ?? null),
        runtimeMinutes:
          existing.runtimeMinutes ?? (input.runtimeMinutes ?? null),
        pageCount: existing.pageCount ?? (input.pageCount ?? null),
        episodeCount: existing.episodeCount ?? (input.episodeCount ?? null),
        metadataJson: mergedMetadata ? JSON.stringify(mergedMetadata) : null,
        updatedAt: now,
      };
      this.ctx.db
        .update(schema.mediaItems)
        .set(next)
        .where(eq(schema.mediaItems.id, existing.id))
        .run();
      return mapMediaItemRow({ ...existing, ...next });
    }

    const id = randomUUID();
    const row: schema.MediaItemRow = {
      id,
      kind: input.kind,
      provider: input.provider,
      externalId,
      title: input.title,
      subtitle: input.subtitle ?? null,
      year: input.year ?? null,
      posterUrl: input.posterUrl ?? null,
      localPoster: null,
      runtimeMinutes: input.runtimeMinutes ?? null,
      pageCount: input.pageCount ?? null,
      episodeCount: input.episodeCount ?? null,
      baselineEpisodes: null,
      baselineSeason: null,
      baselineEpisode: null,
      metadataJson: input.metadata ? JSON.stringify(input.metadata) : null,
      overridesJson: null,
      ignored: false,
      createdAt: now,
      updatedAt: now,
    };

    this.ctx.db.insert(schema.mediaItems).values(row).run();
    return mapMediaItemRow(row);
  }

  applyMediaItemOverrides(
    id: string,
    patch: UpdateMediaItemPatch,
    now = Date.now(),
  ): { item: MediaItem; removedLocalPoster: string | null } | null {
    const existing = this.ctx.db
      .select()
      .from(schema.mediaItems)
      .where(eq(schema.mediaItems.id, id))
      .get();
    if (!existing) return null;

    const currentOverrides = parseOverridesJson(existing.overridesJson) ?? {};
    const prevLocalPoster =
      currentOverrides.localPoster ?? existing.localPoster ?? null;

    const nextOverrides: MediaItemOverrides = patch.resetAll
      ? {}
      : { ...currentOverrides };

    if (!patch.resetAll && patch.resetFields) {
      for (const field of patch.resetFields) {
        if (field === "poster") {
          delete nextOverrides.posterUrl;
          delete nextOverrides.localPoster;
        } else {
          delete nextOverrides[field];
        }
      }
    }

    if (patch.title !== undefined) {
      if (patch.title === existing.title) {
        delete nextOverrides.title;
      } else {
        nextOverrides.title = patch.title;
      }
    }
    if (patch.subtitle !== undefined) {
      if (patch.subtitle === existing.subtitle) {
        delete nextOverrides.subtitle;
      } else {
        nextOverrides.subtitle = patch.subtitle;
      }
    }
    if (patch.year !== undefined) {
      if (patch.year === existing.year) {
        delete nextOverrides.year;
      } else {
        nextOverrides.year = patch.year;
      }
    }
    if (patch.posterUrl !== undefined) {
      delete nextOverrides.localPoster;
      if (patch.posterUrl === existing.posterUrl) {
        delete nextOverrides.posterUrl;
      } else {
        nextOverrides.posterUrl = patch.posterUrl;
      }
    }
    if (patch.runtimeMinutes !== undefined) {
      if (patch.runtimeMinutes === existing.runtimeMinutes) {
        delete nextOverrides.runtimeMinutes;
      } else {
        nextOverrides.runtimeMinutes = patch.runtimeMinutes;
      }
    }
    if (patch.pageCount !== undefined) {
      if (patch.pageCount === existing.pageCount) {
        delete nextOverrides.pageCount;
      } else {
        nextOverrides.pageCount = patch.pageCount;
      }
    }
    if (patch.episodeCount !== undefined) {
      if (patch.episodeCount === existing.episodeCount) {
        delete nextOverrides.episodeCount;
      } else {
        nextOverrides.episodeCount = patch.episodeCount;
      }
    }

    const nextLocalPoster = nextOverrides.localPoster ?? null;
    const removedLocalPoster =
      prevLocalPoster && prevLocalPoster !== nextLocalPoster
        ? prevLocalPoster
        : null;

    const nextBaselineEpisodes =
      patch.baselineEpisodes !== undefined
        ? patch.baselineEpisodes
        : existing.baselineEpisodes;
    const clearingBaseline =
      patch.baselineEpisodes === null &&
      patch.baselineSeason === undefined &&
      patch.baselineEpisode === undefined;
    const nextBaselineSeason = clearingBaseline
      ? null
      : patch.baselineSeason !== undefined
        ? patch.baselineSeason
        : existing.baselineSeason;
    const nextBaselineEpisode = clearingBaseline
      ? null
      : patch.baselineEpisode !== undefined
        ? patch.baselineEpisode
        : existing.baselineEpisode;

    const next = {
      localPoster: nextLocalPoster,
      baselineEpisodes: nextBaselineEpisodes,
      baselineSeason: nextBaselineSeason,
      baselineEpisode: nextBaselineEpisode,
      metadataJson:
        patch.metadata !== undefined
          ? patch.metadata
            ? JSON.stringify(patch.metadata)
            : null
          : existing.metadataJson,
      overridesJson: serializeOverrides(nextOverrides),
      ignored: patch.ignored !== undefined ? patch.ignored : existing.ignored,
      updatedAt: now,
    };

    this.ctx.db
      .update(schema.mediaItems)
      .set(next)
      .where(eq(schema.mediaItems.id, id))
      .run();

    return {
      item: mapMediaItemRow({ ...existing, ...next }),
      removedLocalPoster,
    };
  }

  updateMediaItem(
    id: string,
    patch: UpdateMediaItemPatch,
    now = Date.now(),
  ): MediaItem | null {
    return this.applyMediaItemOverrides(id, patch, now)?.item ?? null;
  }

  setMediaItemIgnored(
    id: string,
    ignored: boolean,
    now = Date.now(),
  ): MediaItem | null {
    const existing = this.ctx.db
      .select()
      .from(schema.mediaItems)
      .where(eq(schema.mediaItems.id, id))
      .get();
    if (!existing) return null;

    if (existing.ignored === ignored) {
      return mapMediaItemRow(existing);
    }

    const next = {
      ignored,
      updatedAt: now,
    };
    this.ctx.db
      .update(schema.mediaItems)
      .set(next)
      .where(eq(schema.mediaItems.id, id))
      .run();
    return mapMediaItemRow({ ...existing, ...next });
  }

  countIgnoredMediaItems(): number {
    const row = this.ctx.sqlite
      .prepare("SELECT COUNT(*) AS count FROM media_items WHERE ignored = 1")
      .get() as { count: number };
    return row.count;
  }

  listIgnoredMediaItems(): IgnoredMediaItemSummary[] {
    const rows = this.ctx.sqlite
      .prepare(
        `
        SELECT
          i.*,
          COUNT(l.id) AS log_count,
          MAX(l.logged_at) AS last_logged_at
        FROM media_items i
        LEFT JOIN consumption_logs l ON l.item_id = i.id
        WHERE i.ignored = 1
        GROUP BY i.id
        ORDER BY i.updated_at DESC, i.title ASC
        `,
      )
      .all() as (RawMediaItemRow & {
      log_count: number;
      last_logged_at: number | null;
    })[];

    return rows.map((row) => ({
      item: mapRawMediaItemRow(row),
      logCount: row.log_count,
      lastLoggedAt: row.last_logged_at,
    }));
  }

  listUnignoredGameSyncStates(): TrackedGameCandidate[] {
    const rows = this.ctx.sqlite
      .prepare(
        `
        SELECT
          g.platform AS platform,
          g.external_game_id AS external_game_id,
          g.item_id AS item_id,
          g.game_name AS game_name,
          g.last_playtime_minutes AS last_playtime_minutes,
          g.last_played_at AS last_played_at
        FROM game_sync_state g
        LEFT JOIN media_items i ON i.id = g.item_id
        WHERE g.item_id IS NULL OR COALESCE(i.ignored, 0) = 0
        ORDER BY COALESCE(g.last_played_at, 0) DESC, g.last_playtime_minutes DESC, g.game_name ASC
        `,
      )
      .all() as {
      platform: GameSyncPlatform;
      external_game_id: string;
      item_id: string | null;
      game_name: string;
      last_playtime_minutes: number;
      last_played_at: number | null;
    }[];

    return rows.map((row) => ({
      platform: row.platform,
      externalGameId: row.external_game_id,
      itemId: row.item_id,
      gameName: row.game_name,
      playtimeMinutes: row.last_playtime_minutes,
      lastPlayedAt: row.last_played_at,
    }));
  }

  findMediaItemBySteamAppId(appId: string): MediaItem | null {
    const byManual = this.findMediaItemByExternal(
      "manual",
      "game",
      `steam:${appId}`,
    );
    if (byManual) return byManual;

    const row = this.ctx.sqlite
      .prepare(
        `
        SELECT *
        FROM media_items
        WHERE kind = 'game'
          AND json_extract(metadata_json, '$.steamAppId') = ?
        LIMIT 1
        `,
      )
      .get(appId) as RawMediaItemRow | undefined;

    return row ? mapRawMediaItemRow(row) : null;
  }

  findMediaItemByEpicArtifactId(artifactId: string): MediaItem | null {
    const byManual = this.findMediaItemByExternal(
      "manual",
      "game",
      `epic:${artifactId}`,
    );
    if (byManual) return byManual;

    const row = this.ctx.sqlite
      .prepare(
        `
        SELECT *
        FROM media_items
        WHERE kind = 'game'
          AND json_extract(metadata_json, '$.epicArtifactId') = ?
        LIMIT 1
        `,
      )
      .get(artifactId) as RawMediaItemRow | undefined;

    return row ? mapRawMediaItemRow(row) : null;
  }

  setMediaItemBaseline(
    id: string,
    baseline: {
      baselineEpisodes: number | null;
      baselineSeason: number | null;
      baselineEpisode: number | null;
    },
    now = Date.now(),
  ): MediaItem | null {
    const existing = this.ctx.db
      .select()
      .from(schema.mediaItems)
      .where(eq(schema.mediaItems.id, id))
      .get();
    if (!existing) return null;

    const next = {
      baselineEpisodes: baseline.baselineEpisodes,
      baselineSeason: baseline.baselineSeason,
      baselineEpisode: baseline.baselineEpisode,
      updatedAt: now,
    };
    this.ctx.db
      .update(schema.mediaItems)
      .set(next)
      .where(eq(schema.mediaItems.id, id))
      .run();
    return mapMediaItemRow({ ...existing, ...next });
  }

  listAniListItemsMissingRuntime(): Array<{ id: string; externalId: string }> {
    const rows = this.ctx.sqlite
      .prepare(
        `
        SELECT id, external_id
        FROM media_items
        WHERE provider = 'anilist' AND kind = 'anime' AND runtime_minutes IS NULL
        `,
      )
      .all() as { id: string; external_id: string }[];

    return rows
      .filter((row) => /^\d+$/.test(row.external_id))
      .map((row) => ({ id: row.id, externalId: row.external_id }));
  }

  backfillItemRuntimeAndLogs(
    id: string,
    runtimeMinutes: number,
    now = Date.now(),
  ): MediaItem | null {
    if (!Number.isFinite(runtimeMinutes) || runtimeMinutes <= 0) return null;
    const rounded = Math.round(runtimeMinutes);

    return this.ctx.sqlite.transaction(() => {
      const existing = this.ctx.db
        .select()
        .from(schema.mediaItems)
        .where(eq(schema.mediaItems.id, id))
        .get();
      if (!existing) return null;

      const nextRuntime = existing.runtimeMinutes ?? rounded;
      if (existing.runtimeMinutes == null) {
        this.ctx.db
          .update(schema.mediaItems)
          .set({ runtimeMinutes: nextRuntime, updatedAt: now })
          .where(eq(schema.mediaItems.id, id))
          .run();
      }

      const resolved = mapMediaItemRow({
        ...existing,
        runtimeMinutes: nextRuntime,
        updatedAt: existing.runtimeMinutes == null ? now : existing.updatedAt,
      });

      const effectivePerEp = resolved.runtimeMinutes;
      if (effectivePerEp != null && effectivePerEp > 0) {
        this.ctx.sqlite
          .prepare(
            `
            UPDATE consumption_logs
            SET duration_minutes = (COALESCE(ep_end, ep_start) - ep_start + 1) * ?,
                updated_at = ?
            WHERE item_id = ?
              AND kind IN ('anime', 'tv')
              AND duration_minutes IS NULL
              AND ep_start IS NOT NULL
            `,
          )
          .run(effectivePerEp, now, id);
      }

      return resolved;
    })();
  }

  listIgdbItemsMissingUrl(): Array<{ id: string; externalId: string }> {
    const rows = this.ctx.sqlite
      .prepare(
        `
        SELECT id, external_id, metadata_json
        FROM media_items
        WHERE provider = 'igdb' AND kind = 'game'
        `,
      )
      .all() as {
      id: string;
      external_id: string;
      metadata_json: string | null;
    }[];

    const missing: Array<{ id: string; externalId: string }> = [];
    for (const row of rows) {
      if (!/^\d+$/.test(row.external_id)) continue;
      const meta = parseJsonObject(row.metadata_json);
      const hasUrl =
        typeof meta?.url === "string" &&
        (meta.url.trim().startsWith("https://") ||
          meta.url.trim().startsWith("http://"));
      const hasSlug =
        typeof meta?.slug === "string" && meta.slug.trim().length > 0;
      if (!hasUrl && !hasSlug) {
        missing.push({ id: row.id, externalId: row.external_id });
      }
    }
    return missing;
  }

  mergeMediaItemMetadata(
    id: string,
    patch: Record<string, unknown>,
    now = Date.now(),
  ): MediaItem | null {
    const existing = this.ctx.db
      .select()
      .from(schema.mediaItems)
      .where(eq(schema.mediaItems.id, id))
      .get();
    if (!existing) return null;

    const merged = mergeMissingMetadata(
      parseJsonObject(existing.metadataJson),
      patch,
    );
    const nextMetadataJson = merged ? JSON.stringify(merged) : null;
    if (nextMetadataJson === existing.metadataJson) {
      return mapMediaItemRow(existing);
    }

    const next = {
      metadataJson: nextMetadataJson,
      updatedAt: now,
    };
    this.ctx.db
      .update(schema.mediaItems)
      .set(next)
      .where(eq(schema.mediaItems.id, id))
      .run();
    return mapMediaItemRow({ ...existing, ...next });
  }

  setItemLocalPoster(
    id: string,
    filename: string,
    now = Date.now(),
  ): { item: MediaItem; removedLocalPoster: string | null } | null {
    const existing = this.ctx.db
      .select()
      .from(schema.mediaItems)
      .where(eq(schema.mediaItems.id, id))
      .get();
    if (!existing) return null;

    const currentOverrides = parseOverridesJson(existing.overridesJson) ?? {};
    const prevLocalPoster =
      currentOverrides.localPoster ?? existing.localPoster ?? null;

    const nextOverrides: MediaItemOverrides = { ...currentOverrides };
    delete nextOverrides.posterUrl;
    nextOverrides.localPoster = filename;

    const next = {
      localPoster: filename,
      overridesJson: serializeOverrides(nextOverrides),
      updatedAt: now,
    };

    this.ctx.db
      .update(schema.mediaItems)
      .set(next)
      .where(eq(schema.mediaItems.id, id))
      .run();

    return {
      item: mapMediaItemRow({ ...existing, ...next }),
      removedLocalPoster:
        prevLocalPoster && prevLocalPoster !== filename ? prevLocalPoster : null,
    };
  }
}
