import {
  normalizeArtworkAlbumKey,
  type ScrobblDatabase,
} from "../db/index.js";
import type { AppLogger } from "../logger.js";
import { fetchWithTimeout, type FetchLike } from "./types.js";

const ARTWORK_RESOLVER_VERSION = 2;
const MISS_RETRY_TTL_MS = 24 * 60 * 60 * 1000;
const TRANSIENT_COOLDOWN_MS = 5 * 60 * 1000;
const ITUNES_RATE_LIMIT_BACKOFF_MS = 60 * 1000;
const MAX_ENQUEUE_BACKLOG = 60;

type DeezerAlbumSearchResponse = {
  data?: Array<{
    title?: string;
    cover_big?: string;
    cover_medium?: string;
    cover?: string;
  }>;
};

type ItunesSearchResponse = {
  resultCount?: number;
  results?: Array<{
    artistName?: string;
    collectionName?: string;
    artworkUrl100?: string;
    artworkUrl60?: string;
  }>;
};

type ProviderLookupResult = {
  artUrl: string | null;
  transientError: boolean;
};

type QueuedJob = {
  dedupeKey: string;
  run: () => Promise<string | null>;
  resolve: (value: string | null) => void;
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
  cancelPending: () => void;
};

function normalizeForMatch(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function stripAlbumEdition(value: string): string {
  return value
    .replace(
      /\s*[([][^)\]]*(deluxe|expanded|expansion|remaster|edition|version|extended play|bonus|anniversary|special|complete|standard|explicit|clean|ep|single)[^)\]]*[)\]]/gi,
      "",
    )
    .replace(/\s*[-–—]\s*(ep|single)$/i, "")
    .trim();
}

function containsWordPhrase(haystack: string, needle: string): boolean {
  if (!haystack || !needle) return false;
  if (haystack === needle) return true;
  return ` ${haystack} `.includes(` ${needle} `);
}

function scoreItunesCandidate(
  artistName: string,
  albumName: string,
  candArtist?: string,
  candAlbum?: string,
): number {
  const a1 = normalizeForMatch(artistName);
  const a2 = normalizeForMatch(candArtist ?? "");
  const b1 = normalizeForMatch(albumName);
  const b1Stripped = normalizeForMatch(stripAlbumEdition(albumName));
  const b2 = normalizeForMatch(candAlbum ?? "");
  const b2Stripped = normalizeForMatch(stripAlbumEdition(candAlbum ?? ""));

  if (!a1 || !a2 || !b1 || !b2) return 0;

  const exactArtist = a1 === a2;
  const artistMatches =
    exactArtist ||
    (a1.length >= 3 && containsWordPhrase(a2, a1)) ||
    (a2.length >= 3 && containsWordPhrase(a1, a2));
  if (!artistMatches) return 0;

  let albumScore = 0;
  if (b1 === b2) {
    albumScore = 100;
  } else if (b1Stripped && b1Stripped === b2Stripped) {
    albumScore = 90;
  } else if (
    (b1.length >= 4 && containsWordPhrase(b2, b1)) ||
    (b2.length >= 4 && containsWordPhrase(b1, b2))
  ) {
    albumScore = 80;
  } else if (
    b1Stripped.length >= 4 &&
    b2Stripped.length >= 4 &&
    (containsWordPhrase(b2Stripped, b1Stripped) ||
      containsWordPhrase(b1Stripped, b2Stripped))
  ) {
    albumScore = 70;
  }

  if (albumScore === 0) return 0;
  return albumScore + (exactArtist ? 5 : 0);
}

function upgradeItunesArtworkUrl(rawUrl: string): string {
  return rawUrl.replace(/\/\d+x\d+bb\.(jpg|jpeg|png|webp)$/i, "/600x600bb.$1");
}

function isTransientHttpStatus(status: number): boolean {
  return status === 403 || status === 408 || status === 429 || status >= 500;
}

export function createArtworkResolver(options: {
  db: ScrobblDatabase;
  apiContact?: string;
  fetchImpl?: FetchLike;
  enabled?: boolean;
  minRequestIntervalMs?: number;
  logger?: AppLogger;
}): ArtworkResolver {
  const { db, logger } = options;
  const fetchImpl = options.fetchImpl ?? fetch;
  const enabled = options.enabled ?? true;
  const minRequestIntervalMs =
    options.minRequestIntervalMs ?? (options.fetchImpl ? 0 : 250);
  const contact = options.apiContact?.trim() || "self-hosted";
  const userAgent = `scrobbl/0.1 (${contact})`;

  const storedVersion = db.getSetting<number>("artwork_resolver_version") ?? 0;
  if (storedVersion < ARTWORK_RESOLVER_VERSION) {
    db.clearArtworkMissCache();
    db.setSetting("artwork_resolver_version", ARTWORK_RESOLVER_VERSION);
  }

  const inflight = new Map<string, Promise<string | null>>();
  const transientRetryAfter = new Map<string, number>();
  const queue: QueuedJob[] = [];
  let activeCount = 0;
  let lastRequestStartedAt = 0;
  let itunesRateLimitedUntil = 0;
  let closed = false;

  const isFreshCacheEntry = (
    cacheKey: string,
    now: number,
  ): { hit: boolean; artUrl: string | null } => {
    const cached = db.getArtworkCache(cacheKey);
    if (!cached) return { hit: false, artUrl: null };
    if (cached.status === "found" && cached.artUrl) {
      return { hit: true, artUrl: cached.artUrl };
    }
    if (
      cached.status === "miss" &&
      now - cached.fetchedAt < MISS_RETRY_TTL_MS
    ) {
      return { hit: true, artUrl: null };
    }
    return { hit: false, artUrl: null };
  };

  const fetchCoverArtArchive = async (
    releaseMbid: string,
  ): Promise<ProviderLookupResult> => {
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
        return { artUrl: response.url || url, transientError: false };
      }
      return {
        artUrl: null,
        transientError: isTransientHttpStatus(response.status),
      };
    } catch (error) {
      logger?.warn(
        { err: error, provider: "coverartarchive", releaseMbid },
        "Cover Art Archive lookup failed",
      );
      return { artUrl: null, transientError: true };
    }
  };

  const fetchItunesAlbumArt = async (
    artistName: string,
    albumName: string,
    now: number,
  ): Promise<ProviderLookupResult> => {
    if (now < itunesRateLimitedUntil) {
      return { artUrl: null, transientError: true };
    }

    const cleanAlbum = stripAlbumEdition(albumName) || albumName;
    const queries: Array<{ entity: "song" | "album"; term: string; limit: string }> = [
      { entity: "song", term: `${artistName} ${cleanAlbum}`, limit: "15" },
      { entity: "album", term: `${artistName} ${cleanAlbum}`, limit: "10" },
    ];

    let hadTransientError = false;
    for (const q of queries) {
      const url = `https://itunes.apple.com/search?${new URLSearchParams({
        term: q.term,
        media: "music",
        entity: q.entity,
        limit: q.limit,
      }).toString()}`;
      try {
        const response = await fetchWithTimeout(
          fetchImpl,
          url,
          { headers: { Accept: "application/json", "User-Agent": userAgent } },
          6000,
        );
        if (!response.ok) {
          if (isTransientHttpStatus(response.status)) {
            hadTransientError = true;
            if (response.status === 429 || response.status === 403) {
              itunesRateLimitedUntil = Date.now() + ITUNES_RATE_LIMIT_BACKOFF_MS;
              logger?.warn(
                { provider: "itunes", status: response.status },
                "iTunes artwork search rate-limited; backing off",
              );
              break;
            }
          }
          continue;
        }
        const data = (await response.json()) as ItunesSearchResponse;
        let bestUrl: string | null = null;
        let bestScore = 0;
        for (const item of data.results ?? []) {
          const rawArt = item.artworkUrl100 || item.artworkUrl60;
          if (!rawArt) continue;
          const score = scoreItunesCandidate(
            artistName,
            albumName,
            item.artistName,
            item.collectionName,
          );
          if (score > bestScore) {
            bestScore = score;
            bestUrl = upgradeItunesArtworkUrl(rawArt);
          }
        }
        if (bestUrl) {
          return { artUrl: bestUrl, transientError: false };
        }
      } catch (error) {
        logger?.warn(
          { err: error, provider: "itunes", artistName, albumName },
          "iTunes artwork lookup failed",
        );
        hadTransientError = true;
      }
    }

    return { artUrl: null, transientError: hadTransientError };
  };

  const fetchDeezerAlbumArt = async (
    artistName: string,
    albumName: string,
  ): Promise<ProviderLookupResult> => {
    const queries = [
      `artist:"${artistName}" album:"${albumName}"`,
      `${artistName} ${albumName}`,
    ];
    let hadTransientError = false;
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
        if (!response.ok) {
          if (isTransientHttpStatus(response.status)) {
            hadTransientError = true;
          }
          continue;
        }
        const data = (await response.json()) as DeezerAlbumSearchResponse;
        const first = data.data?.[0];
        const artUrl = first?.cover_big || first?.cover_medium || first?.cover;
        if (artUrl) {
          return { artUrl, transientError: false };
        }
      } catch (error) {
        logger?.warn(
          { err: error, provider: "deezer", artistName, albumName },
          "Deezer artwork lookup failed",
        );
        hadTransientError = true;
      }
    }
    return { artUrl: null, transientError: hadTransientError };
  };

  const drainQueue = (): void => {
    while (!closed && activeCount < 1 && queue.length > 0) {
      const job = queue.shift()!;
      activeCount += 1;

      void (async () => {
        try {
          if (minRequestIntervalMs > 0 && lastRequestStartedAt > 0) {
            const elapsed = Date.now() - lastRequestStartedAt;
            if (elapsed < minRequestIntervalMs) {
              await new Promise((r) =>
                setTimeout(r, minRequestIntervalMs - elapsed),
              );
            }
          }
          if (closed) {
            job.resolve(null);
            return;
          }
          lastRequestStartedAt = Date.now();
          const result = await job.run();
          job.resolve(result);
        } catch (error) {
          logger?.error(
            { err: error, dedupeKey: job.dedupeKey },
            "Background artwork queue job failed",
          );
          job.resolve(null);
        } finally {
          inflight.delete(job.dedupeKey);
          activeCount -= 1;
          drainQueue();
        }
      })();
    }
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
      if (check.hit) {
        if (check.artUrl) {
          db.updateMusicNowPlayingArtIfMatching(
            artistName,
            albumName,
            check.artUrl,
          );
        }
        return check.artUrl;
      }
    }
    if (albumKey) {
      const check = isFreshCacheEntry(albumKey, now);
      if (check.hit) {
        if (check.artUrl) {
          db.updateMusicNowPlayingArtIfMatching(
            artistName,
            albumName,
            check.artUrl,
          );
        }
        return check.artUrl;
      }
    }

    if (!enabled || closed) return null;

    const dedupeKey = mbidKey || albumKey!;
    const retryAfter = transientRetryAfter.get(dedupeKey);
    if (retryAfter !== undefined && now < retryAfter) {
      return null;
    }

    const existingPromise = inflight.get(dedupeKey);
    if (existingPromise) return existingPromise;

    let resolvePromise!: (value: string | null) => void;
    const promise = new Promise<string | null>((resolve) => {
      resolvePromise = resolve;
    });

    inflight.set(dedupeKey, promise);
    queue.push({
      dedupeKey,
      resolve: resolvePromise,
      run: async (): Promise<string | null> => {
        let artUrl: string | null = null;
        let hadTransientError = false;

        if (releaseMbid) {
          const caa = await fetchCoverArtArchive(releaseMbid);
          artUrl = caa.artUrl;
          hadTransientError = hadTransientError || caa.transientError;
        }
        if (!artUrl && albumName) {
          const itunes = await fetchItunesAlbumArt(artistName, albumName, now);
          artUrl = itunes.artUrl;
          hadTransientError = hadTransientError || itunes.transientError;
        }
        if (!artUrl && albumName) {
          const deezer = await fetchDeezerAlbumArt(artistName, albumName);
          artUrl = deezer.artUrl;
          hadTransientError = hadTransientError || deezer.transientError;
        }

        if (artUrl) {
          transientRetryAfter.delete(dedupeKey);
          if (mbidKey) {
            db.setArtworkCache({
              cacheKey: mbidKey,
              artUrl,
              status: "found",
              fetchedAt: now,
            });
          }
          if (albumKey) {
            db.setArtworkCache({
              cacheKey: albumKey,
              artUrl,
              status: "found",
              fetchedAt: now,
            });
          }
          db.updateMusicNowPlayingArtIfMatching(artistName, albumName, artUrl);
          return artUrl;
        }

        if (hadTransientError) {
          transientRetryAfter.set(dedupeKey, now + TRANSIENT_COOLDOWN_MS);
          return null;
        }

        transientRetryAfter.delete(dedupeKey);
        if (mbidKey) {
          db.setArtworkCache({
            cacheKey: mbidKey,
            artUrl: null,
            status: "miss",
            fetchedAt: now,
          });
        }
        if (albumKey) {
          db.setArtworkCache({
            cacheKey: albumKey,
            artUrl: null,
            status: "miss",
            fetchedAt: now,
          });
        }
        return null;
      },
    });

    drainQueue();
    return promise;
  };

  const enqueueLookup = (input: ArtworkLookupInput): void => {
    if (!enabled || closed || queue.length >= MAX_ENQUEUE_BACKLOG) return;
    void resolveArtwork(input).catch((error) => {
      logger?.warn({ err: error }, "Background artwork lookup failed");
    });
  };

  const whenIdle = async (): Promise<void> => {
    while (inflight.size > 0) {
      await Promise.allSettled(Array.from(inflight.values()));
    }
  };

  const cancelPending = (): void => {
    closed = true;
    while (queue.length > 0) {
      const job = queue.shift()!;
      inflight.delete(job.dedupeKey);
      job.resolve(null);
    }
  };

  return {
    resolveArtwork,
    enqueueLookup,
    whenIdle,
    cancelPending,
  };
}
