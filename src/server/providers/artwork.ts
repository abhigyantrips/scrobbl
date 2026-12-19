import {
  normalizeArtworkAlbumKey,
  type ScrobblDatabase,
} from "../database.js";
import { fetchWithTimeout, type FetchLike } from "./types.js";

const MISS_RETRY_TTL_MS = 30 * 86_400_000;

type DeezerAlbumSearchResponse = {
  data?: Array<{
    title?: string;
    cover_big?: string;
    cover_medium?: string;
    cover?: string;
  }>;
};

export type ArtworkLookupInput = {
  artistName: string;
  albumName?: string | null;
  releaseMbid?: string | null;
};

export type ArtworkResolver = {
  resolveArtwork: (
    input: ArtworkLookupInput,
    now?: number,
  ) => Promise<string | null>;
  enqueueLookup: (input: ArtworkLookupInput) => void;
  whenIdle: () => Promise<void>;
};

export function createArtworkResolver(options: {
  db: ScrobblDatabase;
  apiContact?: string;
  fetchImpl?: FetchLike;
  enabled?: boolean;
}): ArtworkResolver {
  const { db } = options;
  const fetchImpl = options.fetchImpl ?? fetch;
  const enabled = options.enabled ?? true;
  const contact = options.apiContact?.trim() || "self-hosted";
  const userAgent = `scrobbl/0.1 (${contact})`;

  const inflight = new Map<string, Promise<string | null>>();

  const isFreshCacheEntry = (
    cacheKey: string,
    now: number,
  ): { hit: boolean; artUrl: string | null } => {
    const cached = db.getArtworkCache(cacheKey);
    if (!cached) return { hit: false, artUrl: null };
    if (cached.status === "found" && cached.artUrl) {
      return { hit: true, artUrl: cached.artUrl };
    }
    if (cached.status === "miss" && now - cached.fetchedAt < MISS_RETRY_TTL_MS) {
      return { hit: true, artUrl: null };
    }
    return { hit: false, artUrl: null };
  };

  const fetchCoverArtArchive = async (
    releaseMbid: string,
  ): Promise<string | null> => {
    const url = `https://coverartarchive.org/release/${encodeURIComponent(releaseMbid)}/front-250`;
    try {
      const response = await fetchWithTimeout(
        fetchImpl,
        url,
        {
          method: "HEAD",
          redirect: "follow",
          headers: { "User-Agent": userAgent },
        },
        6000,
      );
      if (response.ok) {
        return response.url || url;
      }
    } catch {
      // Ignore upstream errors
    }
    return null;
  };

  const fetchDeezerAlbumArt = async (
    artistName: string,
    albumName: string,
  ): Promise<string | null> => {
    const queries = [
      `artist:"${artistName}" album:"${albumName}"`,
      `${artistName} ${albumName}`,
    ];
    for (const q of queries) {
      const url = `https://api.deezer.com/search/album?${new URLSearchParams({
        q,
        limit: "3",
      }).toString()}`;
      try {
        const response = await fetchWithTimeout(
          fetchImpl,
          url,
          { headers: { Accept: "application/json" } },
          6000,
        );
        if (!response.ok) continue;
        const data = (await response.json()) as DeezerAlbumSearchResponse;
        const first = data.data?.[0];
        const artUrl = first?.cover_big || first?.cover_medium || first?.cover;
        if (artUrl) return artUrl;
      } catch {
        // Ignore upstream errors
      }
    }
    return null;
  };

  const resolveArtwork = async (
    input: ArtworkLookupInput,
    now = Date.now(),
  ): Promise<string | null> => {
    const artistName = input.artistName.trim();
    const albumName = input.albumName?.trim() || null;
    const releaseMbid = input.releaseMbid?.trim() || null;
    if (!artistName || (!albumName && !releaseMbid)) {
      return null;
    }

    const mbidKey = releaseMbid ? `mbid:${releaseMbid}` : null;
    const albumKey = albumName
      ? normalizeArtworkAlbumKey(artistName, albumName)
      : null;

    if (mbidKey) {
      const check = isFreshCacheEntry(mbidKey, now);
      if (check.hit) return check.artUrl;
    }
    if (albumKey) {
      const check = isFreshCacheEntry(albumKey, now);
      if (check.hit) return check.artUrl;
    }

    if (!enabled) return null;

    const dedupeKey = mbidKey || albumKey!;
    const existingPromise = inflight.get(dedupeKey);
    if (existingPromise) return existingPromise;

    const task = (async (): Promise<string | null> => {
      let artUrl: string | null = null;

      if (releaseMbid) {
        artUrl = await fetchCoverArtArchive(releaseMbid);
      }
      if (!artUrl && albumName) {
        artUrl = await fetchDeezerAlbumArt(artistName, albumName);
      }

      const status = artUrl ? "found" : "miss";
      if (mbidKey) {
        db.setArtworkCache({
          cacheKey: mbidKey,
          artUrl,
          status,
          fetchedAt: now,
        });
      }
      if (albumKey) {
        db.setArtworkCache({
          cacheKey: albumKey,
          artUrl,
          status,
          fetchedAt: now,
        });
      }

      if (artUrl) {
        db.updateMusicNowPlayingArtIfMatching(artistName, albumName, artUrl);
      }

      return artUrl;
    })();

    inflight.set(dedupeKey, task);
    try {
      return await task;
    } finally {
      inflight.delete(dedupeKey);
    }
  };

  const enqueueLookup = (input: ArtworkLookupInput): void => {
    void resolveArtwork(input).catch(() => {
      // Never propagate background artwork errors
    });
  };

  const whenIdle = async (): Promise<void> => {
    if (inflight.size === 0) return;
    await Promise.allSettled(Array.from(inflight.values()));
  };

  return {
    resolveArtwork,
    enqueueLookup,
    whenIdle,
  };
}
