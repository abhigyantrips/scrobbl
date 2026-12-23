import type { FastifyInstance } from "fastify";
import type {
  IgnoredItemsResponse,
  MediaItem,
  SearchResponse,
  SearchResultItem,
} from "../../shared/types.js";
import {
  createLogSchema,
  ignoreItemSchema,
  searchQuerySchema,
  updateItemSchema,
  updateLogSchema,
} from "../../shared/validation.js";
import type { AuthGuards } from "../auth.js";
import type { ScrobblDatabase } from "../database.js";
import { dateStringToTimestampMs, formatDateInTimezone } from "../dates.js";
import {
  compareSeasonEpisode,
  countPriorSeasonEpisodes,
  HttpError,
  normalizeLogMetrics,
} from "../log-metrics.js";
import {
  deleteLocalPosterFile,
  MAX_LOCAL_POSTER_BYTES,
  saveLocalPoster,
} from "../posters.js";
import type { MetadataProviders } from "../providers/index.js";
import { steamCoverUrl } from "../sync/steam.js";

export type LogRoutesOptions = {
  db: ScrobblDatabase;
  guards: AuthGuards;
  providers: MetadataProviders;
  defaultTimezone: string;
  postersDir: string;
};

function resolveLogTimestamps(
  input: { loggedAt?: number; loggedDate?: string },
  timezone: string,
  fallback?: { loggedAt: number; loggedDate: string },
): { loggedAt: number; loggedDate: string } {
  if (input.loggedAt !== undefined && input.loggedDate !== undefined) {
    return { loggedAt: input.loggedAt, loggedDate: input.loggedDate };
  }
  if (input.loggedAt !== undefined) {
    return {
      loggedAt: input.loggedAt,
      loggedDate: formatDateInTimezone(input.loggedAt, timezone),
    };
  }
  if (input.loggedDate !== undefined) {
    return {
      loggedAt: dateStringToTimestampMs(input.loggedDate, timezone),
      loggedDate: input.loggedDate,
    };
  }
  if (fallback) {
    return fallback;
  }
  const now = Date.now();
  return {
    loggedAt: now,
    loggedDate: formatDateInTimezone(now, timezone),
  };
}

export function registerLogRoutes(
  app: FastifyInstance,
  options: LogRoutesOptions,
): void {
  const { db, guards, providers, defaultTimezone, postersDir } = options;

  app.get(
    "/api/search",
    { preHandler: guards.requireAdmin },
    async (request): Promise<SearchResponse> => {
      const { kind, q } = searchQuerySchema.parse(request.query);

      const localItems = db.searchLocalMediaItems(kind, q, 8);
      const localKeySet = new Set(
        localItems.map((item) => `${item.provider}:${item.externalId}`),
      );

      const localResults: SearchResultItem[] = localItems.map((item) => ({
        source: "local",
        itemId: item.id,
        kind: item.kind,
        provider: item.provider,
        externalId: item.externalId,
        title: item.title,
        subtitle: item.subtitle,
        year: item.year,
        posterUrl: item.posterUrl,
        runtimeMinutes: item.runtimeMinutes,
        pageCount: item.pageCount,
        episodeCount: item.episodeCount,
        baselineEpisodes: item.baselineEpisodes,
        baselineSeason: item.baselineSeason,
        baselineEpisode: item.baselineEpisode,
        ignored: item.ignored,
        metadata: item.metadata,
      }));

      const upstream = await providers.searchUpstream(kind, q);
      const upstreamResults: SearchResultItem[] = [];

      for (const candidate of upstream.results) {
        const key = `${candidate.provider}:${candidate.externalId}`;
        if (localKeySet.has(key)) continue;
        const existingLocal = db.findMediaItemByExternal(
          candidate.provider,
          candidate.kind,
          candidate.externalId,
        );
        if (existingLocal) {
          localKeySet.add(key);
          upstreamResults.push({
            source: "local",
            itemId: existingLocal.id,
            kind: existingLocal.kind,
            provider: existingLocal.provider,
            externalId: existingLocal.externalId,
            title: existingLocal.title,
            subtitle: existingLocal.subtitle,
            year: existingLocal.year,
            posterUrl: existingLocal.posterUrl,
            runtimeMinutes: existingLocal.runtimeMinutes,
            pageCount: existingLocal.pageCount,
            episodeCount: existingLocal.episodeCount,
            baselineEpisodes: existingLocal.baselineEpisodes,
            baselineSeason: existingLocal.baselineSeason,
            baselineEpisode: existingLocal.baselineEpisode,
            ignored: existingLocal.ignored,
            metadata: existingLocal.metadata,
          });
          continue;
        }
        upstreamResults.push({
          source: "provider",
          itemId: null,
          kind: candidate.kind,
          provider: candidate.provider,
          externalId: candidate.externalId,
          title: candidate.title,
          subtitle: candidate.subtitle,
          year: candidate.year,
          posterUrl: candidate.posterUrl,
          runtimeMinutes: candidate.runtimeMinutes,
          pageCount: candidate.pageCount,
          episodeCount: candidate.episodeCount,
          metadata: candidate.metadata,
        });
      }

      return {
        kind,
        query: q,
        results: [...localResults, ...upstreamResults],
        providerConfigured: upstream.configured,
        providerError: upstream.error,
      };
    },
  );

  app.get<{ Params: { id: string } }>(
    "/api/items/:id/suggest",
    { preHandler: guards.requireAdmin },
    async (request, reply) => {
      const suggestion = db.getItemSuggestion(request.params.id);
      if (!suggestion) {
        return reply.code(404).send({ error: "Item not found" });
      }
      return suggestion;
    },
  );

  app.patch<{ Params: { id: string } }>(
    "/api/items/:id",
    { preHandler: guards.requireAdmin },
    async (request, reply) => {
      const body = updateItemSchema.parse(request.body);
      const updated = db.applyMediaItemOverrides(request.params.id, {
        ...body,
        subtitle:
          body.subtitle !== undefined
            ? body.subtitle?.trim() || null
            : undefined,
      });
      if (!updated) {
        return reply.code(404).send({ error: "Item not found" });
      }
      if (updated.removedLocalPoster) {
        await deleteLocalPosterFile(postersDir, updated.removedLocalPoster);
      }
      return updated.item;
    },
  );

  app.get(
    "/api/ignored-items",
    { preHandler: guards.requireAdmin },
    async (): Promise<IgnoredItemsResponse> => ({
      items: db.listIgnoredMediaItems(),
      trackedGames: db.listUnignoredGameSyncStates(),
    }),
  );

  app.post(
    "/api/ignored-items",
    { preHandler: guards.requireAdmin },
    async (request, reply) => {
      const body = ignoreItemSchema.parse(request.body);

      if (body.itemId) {
        const updated = db.setMediaItemIgnored(body.itemId, true);
        if (!updated) {
          return reply.code(404).send({ error: "Item not found" });
        }
        return { item: updated };
      }

      if (body.gameSync) {
        const { platform, externalGameId } = body.gameSync;
        const state = db.getGameSyncState(platform, externalGameId);
        if (!state) {
          return reply.code(404).send({ error: "Tracked game not found" });
        }

        let item: MediaItem | null = state.itemId
          ? db.getMediaItemById(state.itemId)
          : null;

        if (!item) {
          if (platform === "steam") {
            item = db.findMediaItemBySteamAppId(externalGameId);
            if (!item && providers.igdb.configured) {
              try {
                const igdbMatch =
                  await providers.igdb.findGameBySteamAppId(externalGameId);
                if (igdbMatch) {
                  item = db.upsertMediaItem({
                    kind: "game",
                    provider: "igdb",
                    externalId: igdbMatch.externalId,
                    title: igdbMatch.title,
                    subtitle: igdbMatch.subtitle,
                    year: igdbMatch.year,
                    posterUrl:
                      igdbMatch.posterUrl ?? steamCoverUrl(externalGameId),
                    metadata: {
                      ...(igdbMatch.metadata ?? {}),
                      steamAppId: externalGameId,
                    },
                  });
                }
              } catch {
                // Fall back to Steam metadata
              }
            }
            if (!item) {
              item = db.upsertMediaItem({
                kind: "game",
                provider: "manual",
                externalId: `steam:${externalGameId}`,
                title: state.gameName || `Steam App ${externalGameId}`,
                posterUrl: steamCoverUrl(externalGameId),
                metadata: { steamAppId: externalGameId },
              });
            }
          } else {
            item = db.findMediaItemByEpicArtifactId(externalGameId);
            if (
              !item &&
              providers.igdb.configured &&
              state.gameName &&
              state.gameName !== externalGameId
            ) {
              try {
                const candidates = await providers.igdb.searchGames(
                  state.gameName,
                );
                const exact =
                  candidates.find(
                    (c) =>
                      c.title.toLowerCase() === state.gameName.toLowerCase(),
                  ) ?? candidates[0];
                if (exact) {
                  item = db.upsertMediaItem({
                    kind: "game",
                    provider: "igdb",
                    externalId: exact.externalId,
                    title: exact.title,
                    subtitle: exact.subtitle,
                    year: exact.year,
                    posterUrl: exact.posterUrl,
                    metadata: {
                      ...(exact.metadata ?? {}),
                      epicArtifactId: externalGameId,
                    },
                  });
                }
              } catch {
                // Fall back to manual item
              }
            }
            if (!item) {
              item = db.upsertMediaItem({
                kind: "game",
                provider: "manual",
                externalId: `epic:${externalGameId}`,
                title: state.gameName || externalGameId,
                metadata: { epicArtifactId: externalGameId },
              });
            }
          }
        }

        const now = Date.now();
        db.upsertGameSyncState({
          platform,
          externalGameId,
          itemId: item.id,
          gameName: state.gameName,
          lastPlaytimeMinutes: state.lastPlaytimeMinutes,
          lastPlayedAt: state.lastPlayedAt,
          syncedAt: state.syncedAt,
        });
        const ignoredItem = db.setMediaItemIgnored(item.id, true, now) ?? item;
        return reply.code(201).send({ item: ignoredItem });
      }

      const inputItem = body.item!;
      const existing = inputItem.externalId
        ? db.findMediaItemByExternal(
            inputItem.provider,
            inputItem.kind,
            inputItem.externalId,
          )
        : null;

      let targetItem: MediaItem;
      if (existing) {
        targetItem = existing;
      } else {
        const enriched = await providers.enrichItemMetadata({
          kind: inputItem.kind,
          provider: inputItem.provider,
          externalId: inputItem.externalId,
          runtimeMinutes: inputItem.runtimeMinutes,
          metadata: inputItem.metadata,
        });
        targetItem = db.upsertMediaItem({
          kind: inputItem.kind,
          provider: inputItem.provider,
          externalId: inputItem.externalId,
          title: inputItem.title,
          subtitle:
            inputItem.subtitle !== undefined
              ? inputItem.subtitle?.trim() || null
              : (enriched?.subtitle ?? null),
          year: inputItem.year ?? enriched?.year ?? null,
          posterUrl: inputItem.posterUrl ?? enriched?.posterUrl ?? null,
          runtimeMinutes:
            inputItem.runtimeMinutes ?? enriched?.runtimeMinutes ?? null,
          pageCount: inputItem.pageCount ?? enriched?.pageCount ?? null,
          episodeCount:
            inputItem.episodeCount ?? enriched?.episodeCount ?? null,
          metadata:
            enriched?.metadata || inputItem.metadata
              ? {
                  ...(enriched?.metadata ?? {}),
                  ...(inputItem.metadata ?? {}),
                }
              : null,
        });
      }

      const ignoredItem =
        db.setMediaItemIgnored(targetItem.id, true) ?? targetItem;
      return reply.code(201).send({ item: ignoredItem });
    },
  );

  app.delete<{ Params: { id: string } }>(
    "/api/ignored-items/:id",
    { preHandler: guards.requireAdmin },
    async (request, reply) => {
      const updated = db.setMediaItemIgnored(request.params.id, false);
      if (!updated) {
        return reply.code(404).send({ error: "Item not found" });
      }
      return { item: updated };
    },
  );

  app.post<{ Params: { id: string } }>(
    "/api/items/:id/poster",
    {
      preHandler: guards.requireAdmin,
      bodyLimit: MAX_LOCAL_POSTER_BYTES,
    },
    async (request, reply) => {
      const existing = db.getMediaItemById(request.params.id);
      if (!existing) {
        return reply.code(404).send({ error: "Item not found" });
      }

      if (!Buffer.isBuffer(request.body)) {
        throw new HttpError(
          415,
          "Upload a PNG, JPEG, WebP, GIF, or AVIF image",
        );
      }

      let saved: { filename: string; contentType: string };
      try {
        saved = await saveLocalPoster(postersDir, request.body);
      } catch (error) {
        throw new HttpError(
          400,
          error instanceof Error ? error.message : "Invalid image upload",
        );
      }

      const updated = db.setItemLocalPoster(request.params.id, saved.filename);
      if (!updated) {
        await deleteLocalPosterFile(postersDir, saved.filename);
        return reply.code(404).send({ error: "Item not found" });
      }

      if (updated.removedLocalPoster) {
        await deleteLocalPosterFile(postersDir, updated.removedLocalPoster);
      }
      return updated.item;
    },
  );

  app.post(
    "/api/logs",
    { preHandler: guards.requireAdmin },
    async (request, reply) => {
      const body = createLogSchema.parse(request.body);

      let existingItem = body.itemId ? db.getMediaItemById(body.itemId) : null;
      if (body.itemId && !existingItem) {
        throw new HttpError(404, "Referenced item not found");
      }

      let itemToUpsert: Parameters<typeof db.upsertMediaItem>[0] | null = null;
      if (!existingItem && body.item) {
        const enriched = await providers.enrichItemMetadata({
          kind: body.item.kind,
          provider: body.item.provider,
          externalId: body.item.externalId,
          runtimeMinutes: body.item.runtimeMinutes,
          metadata: body.item.metadata,
        });

        itemToUpsert = {
          kind: body.item.kind,
          provider: body.item.provider,
          externalId: body.item.externalId,
          title: body.item.title,
          subtitle:
            body.item.subtitle !== undefined
              ? body.item.subtitle?.trim() || null
              : (enriched?.subtitle ?? null),
          year: body.item.year ?? enriched?.year ?? null,
          posterUrl: body.item.posterUrl ?? enriched?.posterUrl ?? null,
          runtimeMinutes:
            body.item.runtimeMinutes ?? enriched?.runtimeMinutes ?? null,
          pageCount: body.item.pageCount ?? enriched?.pageCount ?? null,
          episodeCount:
            body.item.episodeCount ?? enriched?.episodeCount ?? null,
          metadata:
            enriched?.metadata || body.item.metadata
              ? {
                  ...(enriched?.metadata ?? {}),
                  ...(body.item.metadata ?? {}),
                }
              : null,
        };
      }

      if (!existingItem && !itemToUpsert) {
        throw new HttpError(400, "Either itemId or item is required");
      }

      const targetKind = existingItem ? existingItem.kind : itemToUpsert!.kind;
      const metricContext = existingItem ?? {
        runtimeMinutes: itemToUpsert!.runtimeMinutes ?? null,
        pageCount: itemToUpsert!.pageCount ?? null,
      };

      const profile = db.getProfileSettings(defaultTimezone);
      const { loggedAt, loggedDate } = resolveLogTimestamps(
        body,
        profile.timezone,
      );

      const metrics = normalizeLogMetrics(targetKind, metricContext, {
        completed: body.completed,
        durationMinutes: body.durationMinutes,
        progressPercent: body.progressPercent,
        season: body.season,
        epStart: body.epStart,
        epEnd: body.epEnd,
        pageStart: body.pageStart,
        pageEnd: body.pageEnd,
        pagesRead: body.pagesRead,
      });

      const created = db.sqlite.transaction(() => {
        const item = existingItem ?? db.upsertMediaItem(itemToUpsert!);
        // Re-normalize if existing item in DB already had runtime/pageCount that wasn't on the payload
        const finalMetrics = existingItem
          ? metrics
          : normalizeLogMetrics(item.kind, item, {
              completed: body.completed,
              durationMinutes: body.durationMinutes,
              progressPercent: body.progressPercent,
              season: body.season,
              epStart: body.epStart,
              epEnd: body.epEnd,
              pageStart: body.pageStart,
              pageEnd: body.pageEnd,
              pagesRead: body.pagesRead,
            });

        if (item.kind === "anime") {
          if (
            body.baselineBeforeStart &&
            finalMetrics.epStart != null &&
            finalMetrics.epStart > 1
          ) {
            const candidate = finalMetrics.epStart - 1;
            const nextBaseline = Math.max(item.baselineEpisodes ?? 0, candidate);
            db.setMediaItemBaseline(item.id, {
              baselineEpisodes: nextBaseline,
              baselineSeason: null,
              baselineEpisode: null,
            });
          } else if (body.baselineEpisodes != null) {
            const nextBaseline = Math.max(
              item.baselineEpisodes ?? 0,
              body.baselineEpisodes,
            );
            db.setMediaItemBaseline(item.id, {
              baselineEpisodes: nextBaseline,
              baselineSeason: null,
              baselineEpisode: null,
            });
          }
        } else if (item.kind === "tv") {
          if (
            body.baselineBeforeStart &&
            finalMetrics.season != null &&
            finalMetrics.epStart != null &&
            (finalMetrics.season > 1 || finalMetrics.epStart > 1)
          ) {
            const targetSeason = finalMetrics.season;
            const targetEpisode = finalMetrics.epStart - 1;
            const shouldAdvance =
              item.baselineSeason == null ||
              item.baselineEpisode == null ||
              compareSeasonEpisode(
                targetSeason,
                targetEpisode,
                item.baselineSeason,
                item.baselineEpisode,
              ) > 0;
            if (shouldAdvance) {
              const priorSeasonEps = countPriorSeasonEpisodes(
                item.metadata,
                targetSeason,
              );
              const computedEpisodes =
                priorSeasonEps != null
                  ? priorSeasonEps + targetEpisode
                  : (body.baselineEpisodes ?? null);
              db.setMediaItemBaseline(item.id, {
                baselineEpisodes: computedEpisodes,
                baselineSeason: targetSeason,
                baselineEpisode: targetEpisode,
              });
            } else if (
              item.baselineEpisodes == null &&
              body.baselineEpisodes != null
            ) {
              db.setMediaItemBaseline(item.id, {
                baselineEpisodes: body.baselineEpisodes,
                baselineSeason: item.baselineSeason,
                baselineEpisode: item.baselineEpisode,
              });
            }
          } else if (body.baselineEpisodes != null) {
            const nextBaseline = Math.max(
              item.baselineEpisodes ?? 0,
              body.baselineEpisodes,
            );
            db.setMediaItemBaseline(item.id, {
              baselineEpisodes: nextBaseline,
              baselineSeason: item.baselineSeason,
              baselineEpisode: item.baselineEpisode,
            });
          }
        }

        return db.createConsumptionLog({
          itemId: item.id,
          kind: item.kind,
          loggedAt,
          loggedDate,
          ...finalMetrics,
          rating: body.rating ?? null,
          note: body.note?.trim() || null,
          tags: body.tags ?? [],
          source: "manual",
        });
      })();

      return reply.code(201).send(created);
    },
  );

  app.patch<{ Params: { id: string } }>(
    "/api/logs/:id",
    { preHandler: guards.requireAdmin },
    async (request, reply) => {
      const existing = db.getConsumptionLogById(request.params.id);
      if (!existing) {
        return reply.code(404).send({ error: "Log not found" });
      }

      const body = updateLogSchema.parse(request.body);
      const profile = db.getProfileSettings(defaultTimezone);
      const { loggedAt, loggedDate } = resolveLogTimestamps(
        body,
        profile.timezone,
        {
          loggedAt: existing.loggedAt,
          loggedDate: existing.loggedDate,
        },
      );

      const metricFieldsTouched =
        body.completed !== undefined ||
        body.durationMinutes !== undefined ||
        body.progressPercent !== undefined ||
        body.season !== undefined ||
        body.epStart !== undefined ||
        body.epEnd !== undefined ||
        body.pageStart !== undefined ||
        body.pageEnd !== undefined ||
        body.pagesRead !== undefined;

      let metricPatch: Partial<ReturnType<typeof normalizeLogMetrics>> = {};
      if (metricFieldsTouched) {
        const recalcMoviePercent =
          existing.kind === "movie" &&
          body.durationMinutes !== undefined &&
          body.progressPercent === undefined;
        const recalcMovieDuration =
          existing.kind === "movie" &&
          body.progressPercent !== undefined &&
          body.durationMinutes === undefined;
        const recalcEpisodeDuration =
          (existing.kind === "tv" || existing.kind === "anime") &&
          (body.epStart !== undefined || body.epEnd !== undefined) &&
          body.durationMinutes === undefined &&
          existing.item.runtimeMinutes != null;
        const recalcBookRange =
          existing.kind === "book" &&
          (body.pageStart !== undefined || body.pageEnd !== undefined);

        metricPatch = normalizeLogMetrics(existing.kind, existing.item, {
          completed: body.completed,
          durationMinutes:
            body.durationMinutes !== undefined
              ? body.durationMinutes
              : recalcMovieDuration || recalcEpisodeDuration
                ? null
                : existing.durationMinutes,
          progressPercent:
            body.progressPercent !== undefined
              ? body.progressPercent
              : recalcMoviePercent || (recalcBookRange && body.progressPercent === undefined)
                ? null
                : existing.progressPercent,
          season: body.season !== undefined ? body.season : existing.season,
          epStart: body.epStart !== undefined ? body.epStart : existing.epStart,
          epEnd:
            body.epEnd !== undefined
              ? body.epEnd
              : body.epStart !== undefined && existing.epEnd != null && existing.epEnd < (body.epStart ?? 0)
                ? body.epStart
                : existing.epEnd,
          pageStart:
            body.pageStart !== undefined ? body.pageStart : existing.pageStart,
          pageEnd: body.pageEnd !== undefined ? body.pageEnd : existing.pageEnd,
          pagesRead:
            body.pagesRead !== undefined
              ? body.pagesRead
              : recalcBookRange
                ? null
                : existing.pagesRead,
        });
      }

      const updated = db.updateConsumptionLog(existing.id, {
        loggedAt,
        loggedDate,
        ...metricPatch,
        rating: body.rating !== undefined ? body.rating : undefined,
        note:
          body.note !== undefined ? body.note?.trim() || null : undefined,
        tags: body.tags !== undefined ? body.tags : undefined,
      });

      return updated;
    },
  );

  app.delete<{ Params: { id: string } }>(
    "/api/logs/:id",
    { preHandler: guards.requireAdmin },
    async (request, reply) => {
      const deleted = db.deleteConsumptionLog(request.params.id);
      if (!deleted) {
        return reply.code(404).send({ error: "Log not found" });
      }
      return { ok: true, id: request.params.id };
    },
  );
}
