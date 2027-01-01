import type {
  IgnoredItemsResponse,
  MediaItem,
  MediaKind,
  SearchResponse,
  SearchResultItem,
} from "../../shared/types.js";
import type {
  IgnoreItemInput,
  UpdateItemInput,
} from "../../shared/validation.js";
import type { ScrobblDatabase } from "../db/index.js";
import { HttpError } from "../log-metrics.js";
import type { AppLogger } from "../logger.js";
import { deleteLocalPosterFile, saveLocalPoster } from "../posters.js";
import type { IgdbProvider } from "../providers/igdb.js";
import type { MetadataProviders } from "../providers/index.js";

export function steamCoverUrl(appId: string): string {
  return `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/library_600x900_2x.jpg`;
}

export async function resolveSteamGameMediaItem(options: {
  db: ScrobblDatabase;
  igdb: IgdbProvider;
  appId: string;
  gameName: string;
  checkExistingBySteamId?: boolean;
  logger?: AppLogger;
}): Promise<MediaItem> {
  const { db, igdb, appId, gameName, checkExistingBySteamId, logger } = options;

  if (checkExistingBySteamId) {
    const existing = db.findMediaItemBySteamAppId(appId);
    if (existing) return existing;
  } else {
    const existingManual = db.findMediaItemByExternal(
      "manual",
      "game",
      `steam:${appId}`,
    );
    if (existingManual) return existingManual;
  }

  if (igdb.configured) {
    try {
      const igdbMatch = await igdb.findGameBySteamAppId(appId);
      if (igdbMatch) {
        return db.upsertMediaItem({
          kind: "game",
          provider: "igdb",
          externalId: igdbMatch.externalId,
          title: igdbMatch.title,
          subtitle: igdbMatch.subtitle,
          year: igdbMatch.year,
          posterUrl: igdbMatch.posterUrl ?? steamCoverUrl(appId),
          metadata: {
            ...(igdbMatch.metadata ?? {}),
            steamAppId: appId,
          },
        });
      }
    } catch (error) {
      logger?.warn(
        { err: error, appId },
        "IGDB lookup by Steam AppID failed; falling back to Steam metadata",
      );
    }
  }

  return db.upsertMediaItem({
    kind: "game",
    provider: "manual",
    externalId: `steam:${appId}`,
    title: gameName || `Steam App ${appId}`,
    posterUrl: steamCoverUrl(appId),
    metadata: { steamAppId: appId },
  });
}

export async function resolveEpicGameMediaItem(options: {
  db: ScrobblDatabase;
  igdb: IgdbProvider;
  artifactId: string;
  gameName: string;
  checkExistingByArtifactId?: boolean;
  logger?: AppLogger;
}): Promise<MediaItem> {
  const { db, igdb, artifactId, gameName, checkExistingByArtifactId, logger } =
    options;

  if (checkExistingByArtifactId) {
    const existing = db.findMediaItemByEpicArtifactId(artifactId);
    if (existing) return existing;
  } else {
    const existingManual = db.findMediaItemByExternal(
      "manual",
      "game",
      `epic:${artifactId}`,
    );
    if (existingManual) return existingManual;
  }

  if (igdb.configured && gameName && gameName !== artifactId) {
    try {
      const candidates = await igdb.searchGames(gameName);
      const exact =
        candidates.find(
          (c) => c.title.toLowerCase() === gameName.toLowerCase(),
        ) ?? candidates[0];
      if (exact) {
        return db.upsertMediaItem({
          kind: "game",
          provider: "igdb",
          externalId: exact.externalId,
          title: exact.title,
          subtitle: exact.subtitle,
          year: exact.year,
          posterUrl: exact.posterUrl,
          metadata: {
            ...(exact.metadata ?? {}),
            epicArtifactId: artifactId,
          },
        });
      }
    } catch (error) {
      logger?.warn(
        { err: error, artifactId, gameName },
        "IGDB lookup for Epic game failed; falling back to manual item",
      );
    }
  }

  return db.upsertMediaItem({
    kind: "game",
    provider: "manual",
    externalId: `epic:${artifactId}`,
    title: gameName || artifactId,
    metadata: { epicArtifactId: artifactId },
  });
}

function toLocalSearchResult(item: MediaItem): SearchResultItem {
  return {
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
  };
}

export type ItemService = {
  searchMedia: (kind: MediaKind, query: string) => Promise<SearchResponse>;
  updateItemOverrides: (
    id: string,
    body: UpdateItemInput,
  ) => Promise<MediaItem | null>;
  uploadLocalPoster: (id: string, buffer: Buffer) => Promise<MediaItem | null>;
  listIgnoredItems: () => IgnoredItemsResponse;
  ignoreItem: (
    body: IgnoreItemInput,
  ) => Promise<{ item: MediaItem; created: boolean } | null>;
  unignoreItem: (id: string) => MediaItem | null;
};

export function createItemService(options: {
  db: ScrobblDatabase;
  providers: MetadataProviders;
  postersDir: string;
  logger?: AppLogger;
}): ItemService {
  const { db, providers, postersDir, logger } = options;

  const searchMedia = async (
    kind: MediaKind,
    q: string,
  ): Promise<SearchResponse> => {
    const localItems = db.searchLocalMediaItems(kind, q, 8);
    const localKeySet = new Set(
      localItems.map((item) => `${item.provider}:${item.externalId}`),
    );
    const localResults = localItems.map(toLocalSearchResult);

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
        upstreamResults.push(toLocalSearchResult(existingLocal));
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
  };

  const updateItemOverrides = async (
    id: string,
    body: UpdateItemInput,
  ): Promise<MediaItem | null> => {
    const updated = db.applyMediaItemOverrides(id, {
      ...body,
      subtitle:
        body.subtitle !== undefined
          ? body.subtitle?.trim() || null
          : undefined,
    });
    if (!updated) return null;
    if (updated.removedLocalPoster) {
      await deleteLocalPosterFile(postersDir, updated.removedLocalPoster);
    }
    return updated.item;
  };

  const uploadLocalPoster = async (
    id: string,
    buffer: Buffer,
  ): Promise<MediaItem | null> => {
    const existing = db.getMediaItemById(id);
    if (!existing) return null;

    let saved: { filename: string; contentType: string };
    try {
      saved = await saveLocalPoster(postersDir, buffer);
    } catch (error) {
      throw new HttpError(
        400,
        error instanceof Error ? error.message : "Invalid image upload",
      );
    }

    const updated = db.setItemLocalPoster(id, saved.filename);
    if (!updated) {
      await deleteLocalPosterFile(postersDir, saved.filename);
      return null;
    }

    if (updated.removedLocalPoster) {
      await deleteLocalPosterFile(postersDir, updated.removedLocalPoster);
    }
    return updated.item;
  };

  const listIgnoredItems = (): IgnoredItemsResponse => ({
    items: db.listIgnoredMediaItems(),
    trackedGames: db.listUnignoredGameSyncStates(),
  });

  const ignoreItem = async (
    body: IgnoreItemInput,
  ): Promise<{ item: MediaItem; created: boolean } | null> => {
    if (body.itemId) {
      const updated = db.setMediaItemIgnored(body.itemId, true);
      if (!updated) return null;
      return { item: updated, created: false };
    }

    if (body.gameSync) {
      const { platform, externalGameId } = body.gameSync;
      const state = db.getGameSyncState(platform, externalGameId);
      if (!state) {
        throw new HttpError(404, "Tracked game not found");
      }

      let item: MediaItem | null = state.itemId
        ? db.getMediaItemById(state.itemId)
        : null;

      if (!item) {
        item =
          platform === "steam"
            ? await resolveSteamGameMediaItem({
                db,
                igdb: providers.igdb,
                appId: externalGameId,
                gameName: state.gameName,
                checkExistingBySteamId: true,
                logger,
              })
            : await resolveEpicGameMediaItem({
                db,
                igdb: providers.igdb,
                artifactId: externalGameId,
                gameName: state.gameName,
                checkExistingByArtifactId: true,
                logger,
              });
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
      return { item: ignoredItem, created: true };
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
        episodeCount: inputItem.episodeCount ?? enriched?.episodeCount ?? null,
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
    return { item: ignoredItem, created: true };
  };

  const unignoreItem = (id: string): MediaItem | null =>
    db.setMediaItemIgnored(id, false);

  return {
    searchMedia,
    updateItemOverrides,
    uploadLocalPoster,
    listIgnoredItems,
    ignoreItem,
    unignoreItem,
  };
}
