import type {
  MusicListenItem,
  MusicNowPlayingInfo,
  RankedMusicStat,
} from "../../shared/types.js";
import type { ScrobblDatabase } from "../db/index.js";
import type { AppLogger } from "../logger.js";
import type { AniListProvider } from "../providers/anilist.js";
import type {
  ArtworkLookupInput,
  ArtworkResolver,
} from "../providers/artwork.js";
import type { IgdbProvider } from "../providers/igdb.js";

const IGDB_BACKFILL_RETRY_COOLDOWN_MS = 15 * 60 * 1000;
const ANILIST_BACKFILL_RETRY_COOLDOWN_MS = 15 * 60 * 1000;
const READ_ARTWORK_BACKFILL_LIMIT = 40;

export type MetadataBackfillService = {
  ensureIgdbMetadataBackfilled: () => Promise<void>;
  ensureAniListMetadataBackfilled: () => Promise<void>;
  ensureReadMetadataBackfilled: () => Promise<void>;
  enqueueMissingMusicArtwork: (sources: {
    nowPlaying?: MusicNowPlayingInfo | null;
    topAlbums?: RankedMusicStat[];
    recentListens?: MusicListenItem[];
  }) => void;
};

export function createMetadataBackfillService(options: {
  db: ScrobblDatabase;
  igdb?: IgdbProvider;
  anilist?: AniListProvider;
  artwork?: ArtworkResolver;
  logger?: AppLogger;
}): MetadataBackfillService {
  const { db, igdb, anilist, artwork, logger } = options;

  const igdbBackfillAttemptedAt = new Map<string, number>();
  let inflightIgdbBackfill: Promise<void> | null = null;
  const anilistBackfillAttemptedAt = new Map<string, number>();
  let inflightAniListBackfill: Promise<void> | null = null;

  const enqueueMissingMusicArtwork = (sources: {
    nowPlaying?: MusicNowPlayingInfo | null;
    topAlbums?: RankedMusicStat[];
    recentListens?: MusicListenItem[];
  }): void => {
    if (!artwork) return;
    const candidates = new Map<string, ArtworkLookupInput>();
    const addCandidate = (
      artistName: string | undefined,
      albumName: string | null | undefined,
      releaseMbid?: string | null,
    ) => {
      if (candidates.size >= READ_ARTWORK_BACKFILL_LIMIT) return;
      const artist = artistName?.trim();
      const album = albumName?.trim() || null;
      const mbid = releaseMbid?.trim() || null;
      if (!artist || (!album && !mbid)) return;
      const key = album
        ? `${artist.toLowerCase()}::${album.toLowerCase()}`
        : `mbid:${mbid}`;
      const existing = candidates.get(key);
      if (!existing) {
        candidates.set(key, {
          artistName: artist,
          albumName: album,
          releaseMbid: mbid,
        });
      } else if (!existing.releaseMbid && mbid) {
        existing.releaseMbid = mbid;
      }
    };

    if (sources.nowPlaying && !sources.nowPlaying.artUrl) {
      addCandidate(
        sources.nowPlaying.artistName,
        sources.nowPlaying.albumName,
      );
    }
    for (const album of sources.topAlbums ?? []) {
      if (!album.artUrl) {
        addCandidate(album.artistName, album.name);
      }
    }
    for (const listen of sources.recentListens ?? []) {
      if (!listen.artUrl) {
        addCandidate(listen.artistName, listen.albumName, listen.releaseMbid);
      }
    }

    for (const input of candidates.values()) {
      artwork.enqueueLookup(input);
    }
  };

  const ensureIgdbMetadataBackfilled = async (): Promise<void> => {
    if (!igdb?.configured) return;
    if (inflightIgdbBackfill) {
      await inflightIgdbBackfill;
      return;
    }

    const now = Date.now();
    const pending = db
      .listIgdbItemsMissingUrl()
      .filter(
        (item) =>
          now - (igdbBackfillAttemptedAt.get(item.id) ?? 0) >=
          IGDB_BACKFILL_RETRY_COOLDOWN_MS,
      );
    if (pending.length === 0) return;

    inflightIgdbBackfill = (async () => {
      for (const item of pending) {
        igdbBackfillAttemptedAt.set(item.id, now);
      }
      try {
        const fetched = await igdb.getGamesByIds(
          pending.map((item) => item.externalId),
        );
        const byExternalId = new Map(
          fetched.map((game) => [game.externalId, game]),
        );
        for (const item of pending) {
          const match = byExternalId.get(item.externalId);
          if (!match?.metadata) continue;
          const patch: Record<string, unknown> = {};
          if (typeof match.metadata.slug === "string" && match.metadata.slug) {
            patch.slug = match.metadata.slug;
          }
          if (typeof match.metadata.url === "string" && match.metadata.url) {
            patch.url = match.metadata.url;
          }
          if (Object.keys(patch).length > 0) {
            db.mergeMediaItemMetadata(item.id, patch);
          }
        }
      } catch (error) {
        logger?.warn(
          { err: error, count: pending.length },
          "IGDB metadata backfill failed",
        );
      }
    })();

    try {
      await inflightIgdbBackfill;
    } finally {
      inflightIgdbBackfill = null;
    }
  };

  const ensureAniListMetadataBackfilled = async (): Promise<void> => {
    if (!anilist?.configured) return;
    if (inflightAniListBackfill) {
      await inflightAniListBackfill;
      return;
    }

    const now = Date.now();
    const pending = db
      .listAniListItemsMissingRuntime()
      .filter(
        (item) =>
          now - (anilistBackfillAttemptedAt.get(item.id) ?? 0) >=
          ANILIST_BACKFILL_RETRY_COOLDOWN_MS,
      );
    if (pending.length === 0) return;

    inflightAniListBackfill = (async () => {
      for (const item of pending) {
        anilistBackfillAttemptedAt.set(item.id, now);
      }
      try {
        const fetched = await anilist.getAnimeByIds(
          pending.map((item) => item.externalId),
        );
        const byExternalId = new Map(
          fetched.map((anime) => [anime.externalId, anime]),
        );
        for (const item of pending) {
          const match = byExternalId.get(item.externalId);
          if (!match?.runtimeMinutes || match.runtimeMinutes <= 0) continue;
          db.backfillItemRuntimeAndLogs(item.id, match.runtimeMinutes);
        }
      } catch (error) {
        logger?.warn(
          { err: error, count: pending.length },
          "AniList metadata backfill failed",
        );
      }
    })();

    try {
      await inflightAniListBackfill;
    } finally {
      inflightAniListBackfill = null;
    }
  };

  const ensureReadMetadataBackfilled = async (): Promise<void> => {
    await Promise.all([
      ensureIgdbMetadataBackfilled(),
      ensureAniListMetadataBackfilled(),
    ]);
  };

  return {
    ensureIgdbMetadataBackfilled,
    ensureAniListMetadataBackfilled,
    ensureReadMetadataBackfilled,
    enqueueMissingMusicArtwork,
  };
}
