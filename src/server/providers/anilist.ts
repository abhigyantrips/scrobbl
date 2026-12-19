import {
  fetchWithTimeout,
  type FetchLike,
  type ProviderMediaCandidate,
} from "./types.js";

const ANILIST_GRAPHQL_URL = "https://graphql.anilist.co";

const ANIME_SEARCH_QUERY = `
query ($search: String, $perPage: Int) {
  Page(page: 1, perPage: $perPage) {
    media(search: $search, type: ANIME, sort: SEARCH_MATCH) {
      id
      title {
        english
        romaji
        native
      }
      coverImage {
        large
      }
      seasonYear
      startDate {
        year
      }
      episodes
      status
      genres
      studios(isMain: true) {
        nodes {
          name
        }
      }
    }
  }
}
`;

type AniListMediaNode = {
  id: number;
  title?: {
    english?: string | null;
    romaji?: string | null;
    native?: string | null;
  };
  coverImage?: { large?: string | null };
  seasonYear?: number | null;
  startDate?: { year?: number | null };
  episodes?: number | null;
  status?: string | null;
  genres?: string[];
  studios?: { nodes?: { name: string }[] };
};

export type AniListProvider = {
  readonly configured: boolean;
  searchAnime: (query: string) => Promise<ProviderMediaCandidate[]>;
};

export function createAniListProvider(options?: {
  fetchImpl?: FetchLike;
}): AniListProvider {
  const fetchImpl = options?.fetchImpl ?? fetch;

  const searchAnime = async (
    query: string,
  ): Promise<ProviderMediaCandidate[]> => {
    const response = await fetchWithTimeout(fetchImpl, ANILIST_GRAPHQL_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        query: ANIME_SEARCH_QUERY,
        variables: { search: query, perPage: 10 },
      }),
    });
    if (!response.ok) {
      throw new Error(`AniList request failed (${response.status})`);
    }
    const payload = (await response.json()) as {
      data?: { Page?: { media?: AniListMediaNode[] } };
      errors?: { message?: string }[];
    };
    if (payload.errors?.length && !payload.data?.Page?.media) {
      throw new Error(payload.errors[0]?.message || "AniList GraphQL error");
    }

    const media = payload.data?.Page?.media ?? [];
    return media.map((node) => {
      const english = node.title?.english?.trim() || null;
      const romaji = node.title?.romaji?.trim() || null;
      const native = node.title?.native?.trim() || null;
      const title = english || romaji || native || "Untitled";
      const mainStudio = node.studios?.nodes?.[0]?.name?.trim() || null;
      const subtitle =
        english && romaji && english !== romaji ? romaji : mainStudio;
      const ongoing =
        node.status === "RELEASING" || node.status === "NOT_YET_RELEASED";

      return {
        kind: "anime",
        provider: "anilist",
        externalId: String(node.id),
        title,
        subtitle,
        year: node.seasonYear ?? node.startDate?.year ?? null,
        posterUrl: node.coverImage?.large ?? null,
        runtimeMinutes: null,
        pageCount: null,
        episodeCount:
          !ongoing && typeof node.episodes === "number" && node.episodes > 0
            ? node.episodes
            : null,
        metadata: {
          status: node.status || undefined,
          genres: node.genres ?? [],
          studio: mainStudio || undefined,
          romaji: romaji || undefined,
        },
      };
    });
  };

  return {
    configured: true,
    searchAnime,
  };
}
