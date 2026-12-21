import {
  fetchWithTimeout,
  type FetchLike,
  type ProviderMediaCandidate,
} from "./types.js";

const ANILIST_GRAPHQL_URL = "https://graphql.anilist.co";

const ANIME_MEDIA_FIELDS = `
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
      duration
      status
      genres
      studios(isMain: true) {
        nodes {
          name
        }
      }
`;

const ANIME_SEARCH_QUERY = `
query ($search: String, $perPage: Int) {
  Page(page: 1, perPage: $perPage) {
    media(search: $search, type: ANIME, sort: SEARCH_MATCH) {
      ${ANIME_MEDIA_FIELDS}
    }
  }
}
`;

const ANIME_BY_IDS_QUERY = `
query ($ids: [Int], $perPage: Int) {
  Page(page: 1, perPage: $perPage) {
    media(id_in: $ids, type: ANIME) {
      ${ANIME_MEDIA_FIELDS}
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
  duration?: number | null;
  status?: string | null;
  genres?: string[];
  studios?: { nodes?: { name: string }[] };
};

export type AniListProvider = {
  readonly configured: boolean;
  searchAnime: (query: string) => Promise<ProviderMediaCandidate[]>;
  getAnimeByIds: (externalIds: string[]) => Promise<ProviderMediaCandidate[]>;
  getAnimeById: (externalId: string) => Promise<ProviderMediaCandidate | null>;
};

function mapAniListNode(node: AniListMediaNode): ProviderMediaCandidate {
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
    runtimeMinutes:
      typeof node.duration === "number" && node.duration > 0
        ? Math.round(node.duration)
        : null,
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
}

export function createAniListProvider(options?: {
  fetchImpl?: FetchLike;
}): AniListProvider {
  const fetchImpl = options?.fetchImpl ?? fetch;

  const queryMedia = async (
    query: string,
    variables: Record<string, unknown>,
  ): Promise<ProviderMediaCandidate[]> => {
    const response = await fetchWithTimeout(fetchImpl, ANILIST_GRAPHQL_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ query, variables }),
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
    return media.map(mapAniListNode);
  };

  const searchAnime = async (
    query: string,
  ): Promise<ProviderMediaCandidate[]> => {
    return queryMedia(ANIME_SEARCH_QUERY, { search: query, perPage: 10 });
  };

  const getAnimeByIds = async (
    externalIds: string[],
  ): Promise<ProviderMediaCandidate[]> => {
    const numericIds = Array.from(
      new Set(
        externalIds
          .map((id) => id.trim())
          .filter((id) => /^\d+$/.test(id))
          .map((id) => Number.parseInt(id, 10)),
      ),
    );
    if (numericIds.length === 0) return [];

    const results: ProviderMediaCandidate[] = [];
    for (let i = 0; i < numericIds.length; i += 50) {
      const chunk = numericIds.slice(i, i + 50);
      const batch = await queryMedia(ANIME_BY_IDS_QUERY, {
        ids: chunk,
        perPage: chunk.length,
      });
      results.push(...batch);
    }
    return results;
  };

  const getAnimeById = async (
    externalId: string,
  ): Promise<ProviderMediaCandidate | null> => {
    const [match] = await getAnimeByIds([externalId]);
    return match ?? null;
  };

  return {
    configured: true,
    searchAnime,
    getAnimeByIds,
    getAnimeById,
  };
}
