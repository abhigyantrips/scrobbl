import type {
  MediaKind,
  MediaProvider,
  ProviderHealthEntry,
} from "../../shared/types.js";
import type { AppLogger } from "../logger.js";
import { createAniListProvider, type AniListProvider } from "./anilist.js";
import { createIgdbProvider, type IgdbProvider } from "./igdb.js";
import {
  createOpenLibraryProvider,
  type OpenLibraryProvider,
} from "./openlibrary.js";
import { createTmdbProvider, type TmdbProvider } from "./tmdb.js";
import type { FetchLike, ProviderMediaCandidate } from "./types.js";

export type { ProviderMediaCandidate, FetchLike } from "./types.js";

export type ProvidersConfig = {
  tmdbApiToken?: string;
  twitchClientId?: string;
  twitchClientSecret?: string;
  apiContact?: string;
  fetchImpl?: FetchLike;
  logger?: AppLogger;
};

export type UpstreamSearchResult = {
  results: ProviderMediaCandidate[];
  configured: boolean;
  error: string | null;
};

export type MetadataProviders = {
  tmdb: TmdbProvider;
  anilist: AniListProvider;
  igdb: IgdbProvider;
  openlibrary: OpenLibraryProvider;
  searchUpstream: (
    kind: MediaKind,
    query: string,
  ) => Promise<UpstreamSearchResult>;
  enrichItemMetadata: (input: {
    kind: MediaKind;
    provider: MediaProvider;
    externalId?: string;
    runtimeMinutes?: number | null;
    metadata?: Record<string, unknown> | null;
  }) => Promise<ProviderMediaCandidate | null>;
  getHealth: () => ProviderHealthEntry[];
};

export function createMetadataProviders(
  config: ProvidersConfig = {},
): MetadataProviders {
  const { logger } = config;
  const tmdb = createTmdbProvider({
    apiToken: config.tmdbApiToken,
    fetchImpl: config.fetchImpl,
  });
  const anilist = createAniListProvider({
    fetchImpl: config.fetchImpl,
  });
  const igdb = createIgdbProvider({
    clientId: config.twitchClientId,
    clientSecret: config.twitchClientSecret,
    fetchImpl: config.fetchImpl,
  });
  const openlibrary = createOpenLibraryProvider({
    apiContact: config.apiContact,
    fetchImpl: config.fetchImpl,
  });

  const searchUpstream = async (
    kind: MediaKind,
    query: string,
  ): Promise<UpstreamSearchResult> => {
    try {
      switch (kind) {
        case "movie":
          if (!tmdb.configured) {
            return { results: [], configured: false, error: null };
          }
          return {
            results: await tmdb.searchMovies(query),
            configured: true,
            error: null,
          };
        case "tv":
          if (!tmdb.configured) {
            return { results: [], configured: false, error: null };
          }
          return {
            results: await tmdb.searchTv(query),
            configured: true,
            error: null,
          };
        case "anime":
          return {
            results: await anilist.searchAnime(query),
            configured: true,
            error: null,
          };
        case "game":
          if (!igdb.configured) {
            return { results: [], configured: false, error: null };
          }
          return {
            results: await igdb.searchGames(query),
            configured: true,
            error: null,
          };
        case "book":
          return {
            results: await openlibrary.searchBooks(query),
            configured: true,
            error: null,
          };
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Upstream search failed";
      logger?.warn({ err, kind, query }, "Upstream metadata search failed");
      return {
        results: [],
        configured: true,
        error: message,
      };
    }
  };

  const enrichItemMetadata = async (input: {
    kind: MediaKind;
    provider: MediaProvider;
    externalId?: string;
    runtimeMinutes?: number | null;
    metadata?: Record<string, unknown> | null;
  }): Promise<ProviderMediaCandidate | null> => {
    if (!input.externalId) return null;
    try {
      if (input.provider === "tmdb" && tmdb.configured) {
        if (input.kind === "movie" && input.runtimeMinutes == null) {
          return await tmdb.getMovieDetail(input.externalId);
        }
        if (
          input.kind === "tv" &&
          (!input.metadata?.seasons || input.runtimeMinutes == null)
        ) {
          return await tmdb.getTvDetail(input.externalId);
        }
      }
      if (
        input.provider === "anilist" &&
        input.kind === "anime" &&
        input.runtimeMinutes == null
      ) {
        return await anilist.getAnimeById(input.externalId);
      }
      if (
        input.provider === "igdb" &&
        input.kind === "game" &&
        igdb.configured &&
        !input.metadata?.url &&
        !input.metadata?.slug
      ) {
        return await igdb.getGameById(input.externalId);
      }
    } catch (err) {
      logger?.warn(
        { err, kind: input.kind, provider: input.provider, externalId: input.externalId },
        "Upstream detail enrichment failed",
      );
    }
    return null;
  };

  const getHealth = (): ProviderHealthEntry[] => [
    {
      provider: "tmdb",
      label: "TMDB",
      kinds: ["movie", "tv"],
      configured: tmdb.configured,
      note: tmdb.configured ? undefined : "Set TMDB_API_TOKEN",
    },
    {
      provider: "anilist",
      label: "AniList",
      kinds: ["anime"],
      configured: anilist.configured,
    },
    {
      provider: "igdb",
      label: "IGDB",
      kinds: ["game"],
      configured: igdb.configured,
      note: igdb.configured
        ? undefined
        : "Set TWITCH_CLIENT_ID and TWITCH_CLIENT_SECRET",
    },
    {
      provider: "openlibrary",
      label: "Open Library",
      kinds: ["book"],
      configured: openlibrary.configured,
    },
  ];

  return {
    tmdb,
    anilist,
    igdb,
    openlibrary,
    searchUpstream,
    enrichItemMetadata,
    getHealth,
  };
}
