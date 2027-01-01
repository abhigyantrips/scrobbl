import type { ConsumptionLogWithItem } from "../../shared/types.js";
import type {
  CreateLogInput,
  UpdateLogInput,
} from "../../shared/validation.js";
import type { ScrobblDatabase, UpsertMediaItemInput } from "../db/index.js";
import { resolveLogTimestamps } from "../dates.js";
import {
  compareSeasonEpisode,
  countPriorSeasonEpisodes,
  HttpError,
  normalizeLogMetrics,
} from "../log-metrics.js";
import type { MetadataProviders } from "../providers/index.js";

export type LogService = {
  createLog: (body: CreateLogInput) => Promise<ConsumptionLogWithItem>;
  updateLog: (
    id: string,
    body: UpdateLogInput,
  ) => ConsumptionLogWithItem | null;
  deleteLog: (id: string) => boolean;
};

export function createLogService(options: {
  db: ScrobblDatabase;
  providers: MetadataProviders;
  defaultTimezone: string;
}): LogService {
  const { db, providers, defaultTimezone } = options;

  const createLog = async (
    body: CreateLogInput,
  ): Promise<ConsumptionLogWithItem> => {
    const existingItem = body.itemId ? db.getMediaItemById(body.itemId) : null;
    if (body.itemId && !existingItem) {
      throw new HttpError(404, "Referenced item not found");
    }

    let itemToUpsert: UpsertMediaItemInput | null = null;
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
        episodeCount: body.item.episodeCount ?? enriched?.episodeCount ?? null,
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

    return db.sqlite.transaction(() => {
      const item = existingItem ?? db.upsertMediaItem(itemToUpsert!);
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
  };

  const updateLog = (
    id: string,
    body: UpdateLogInput,
  ): ConsumptionLogWithItem | null => {
    const existing = db.getConsumptionLogById(id);
    if (!existing) return null;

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
            : recalcMoviePercent ||
                (recalcBookRange && body.progressPercent === undefined)
              ? null
              : existing.progressPercent,
        season: body.season !== undefined ? body.season : existing.season,
        epStart: body.epStart !== undefined ? body.epStart : existing.epStart,
        epEnd:
          body.epEnd !== undefined
            ? body.epEnd
            : body.epStart !== undefined &&
                existing.epEnd != null &&
                existing.epEnd < (body.epStart ?? 0)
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

    return db.updateConsumptionLog(existing.id, {
      loggedAt,
      loggedDate,
      ...metricPatch,
      rating: body.rating !== undefined ? body.rating : undefined,
      note: body.note !== undefined ? body.note?.trim() || null : undefined,
      tags: body.tags !== undefined ? body.tags : undefined,
    });
  };

  const deleteLog = (id: string): boolean => db.deleteConsumptionLog(id);

  return {
    createLog,
    updateLog,
    deleteLog,
  };
}
