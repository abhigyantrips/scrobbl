import {
  fetchWithTimeout,
  type FetchLike,
  type ProviderMediaCandidate,
} from "./types.js";

const TWITCH_TOKEN_URL = "https://id.twitch.tv/oauth2/token";
const IGDB_BASE_URL = "https://api.igdb.com/v4";
const IGDB_GAME_FIELDS =
  "name,slug,url,first_release_date,cover.image_id,genres.name,platforms.name";

type IgdbGameRecord = {
  id: number;
  name?: string;
  slug?: string;
  url?: string;
  first_release_date?: number;
  cover?: { image_id?: string };
  genres?: { name: string }[];
  platforms?: { name: string }[];
};

type CachedToken = {
  accessToken: string;
  expiresAt: number;
};

export type IgdbProvider = {
  readonly configured: boolean;
  searchGames: (query: string) => Promise<ProviderMediaCandidate[]>;
  getGameById: (externalId: string) => Promise<ProviderMediaCandidate | null>;
  getGamesByIds: (externalIds: string[]) => Promise<ProviderMediaCandidate[]>;
  findGameBySteamAppId: (
    steamAppId: string,
  ) => Promise<ProviderMediaCandidate | null>;
};

function escapeIgdbString(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function mapIgdbGame(game: IgdbGameRecord): ProviderMediaCandidate {
  const platforms = (game.platforms ?? []).map((p) => p.name).filter(Boolean);
  const genres = (game.genres ?? []).map((g) => g.name).filter(Boolean);
  const year =
    typeof game.first_release_date === "number"
      ? new Date(game.first_release_date * 1000).getUTCFullYear()
      : null;
  const coverId = game.cover?.image_id;
  const rawUrl = game.url?.trim() || null;
  const slug =
    game.slug?.trim() ||
    (rawUrl?.match(/\/games\/([^/?#]+)/)?.[1]?.trim() ?? null);
  const url =
    rawUrl && (rawUrl.startsWith("https://") || rawUrl.startsWith("http://"))
      ? rawUrl
      : slug
        ? `https://www.igdb.com/games/${encodeURIComponent(slug)}`
        : null;

  return {
    kind: "game",
    provider: "igdb",
    externalId: String(game.id),
    title: game.name?.trim() || "Untitled",
    subtitle: platforms.length ? platforms.slice(0, 3).join(", ") : null,
    year,
    posterUrl: coverId
      ? `https://images.igdb.com/igdb/image/upload/t_cover_big/${coverId}.jpg`
      : null,
    runtimeMinutes: null,
    pageCount: null,
    episodeCount: null,
    metadata: {
      genres,
      platforms,
      ...(slug ? { slug } : {}),
      ...(url ? { url } : {}),
    },
  };
}

export function createIgdbProvider(options: {
  clientId?: string;
  clientSecret?: string;
  fetchImpl?: FetchLike;
  now?: () => number;
}): IgdbProvider {
  const clientId = options.clientId?.trim() || "";
  const clientSecret = options.clientSecret?.trim() || "";
  const fetchImpl = options.fetchImpl ?? fetch;
  const nowFn = options.now ?? (() => Date.now());

  let cachedToken: CachedToken | null = null;
  let inflightTokenPromise: Promise<string> | null = null;

  const getAccessToken = async (forceRefresh = false): Promise<string> => {
    const now = nowFn();
    if (!forceRefresh && cachedToken && cachedToken.expiresAt - 60_000 > now) {
      return cachedToken.accessToken;
    }
    if (!forceRefresh && inflightTokenPromise) {
      return inflightTokenPromise;
    }

    inflightTokenPromise = (async () => {
      const params = new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: "client_credentials",
      });
      const response = await fetchWithTimeout(
        fetchImpl,
        `${TWITCH_TOKEN_URL}?${params.toString()}`,
        { method: "POST" },
      );
      if (!response.ok) {
        throw new Error(`Twitch OAuth token request failed (${response.status})`);
      }
      const data = (await response.json()) as {
        access_token?: string;
        expires_in?: number;
      };
      if (!data.access_token) {
        throw new Error("Twitch OAuth response missing access_token");
      }
      const ttlMs = Math.max(120, Number(data.expires_in || 3600)) * 1000;
      cachedToken = {
        accessToken: data.access_token,
        expiresAt: nowFn() + ttlMs,
      };
      return cachedToken.accessToken;
    })();

    try {
      return await inflightTokenPromise;
    } finally {
      inflightTokenPromise = null;
    }
  };

  const queryIgdb = async <T>(
    endpoint: string,
    body: string,
    retried = false,
  ): Promise<T> => {
    const token = await getAccessToken(retried);
    const response = await fetchWithTimeout(
      fetchImpl,
      `${IGDB_BASE_URL}/${endpoint}`,
      {
        method: "POST",
        headers: {
          "Client-ID": clientId,
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
          "Content-Type": "text/plain",
        },
        body,
      },
    );
    if (response.status === 401 && !retried) {
      cachedToken = null;
      return queryIgdb<T>(endpoint, body, true);
    }
    if (!response.ok) {
      throw new Error(`IGDB ${endpoint} request failed (${response.status})`);
    }
    return (await response.json()) as T;
  };

  const searchGames = async (
    query: string,
  ): Promise<ProviderMediaCandidate[]> => {
    if (!clientId || !clientSecret) return [];
    const escaped = escapeIgdbString(query);
    const games = await queryIgdb<IgdbGameRecord[]>(
      "games",
      `search "${escaped}"; fields ${IGDB_GAME_FIELDS}; limit 10;`,
    );
    return games.map(mapIgdbGame);
  };

  const getGameById = async (
    externalId: string,
  ): Promise<ProviderMediaCandidate | null> => {
    if (!clientId || !clientSecret || !/^\d+$/.test(externalId)) return null;
    const games = await queryIgdb<IgdbGameRecord[]>(
      "games",
      `fields ${IGDB_GAME_FIELDS}; where id = ${externalId}; limit 1;`,
    );
    return games[0] ? mapIgdbGame(games[0]) : null;
  };

  const getGamesByIds = async (
    externalIds: string[],
  ): Promise<ProviderMediaCandidate[]> => {
    if (!clientId || !clientSecret) return [];
    const validIds = Array.from(
      new Set(
        externalIds.map((id) => id.trim()).filter((id) => /^\d+$/.test(id)),
      ),
    );
    if (validIds.length === 0) return [];
    const results: ProviderMediaCandidate[] = [];
    for (let i = 0; i < validIds.length; i += 500) {
      const chunk = validIds.slice(i, i + 500);
      const games = await queryIgdb<IgdbGameRecord[]>(
        "games",
        `fields ${IGDB_GAME_FIELDS}; where id = (${chunk.join(",")}); limit ${chunk.length};`,
      );
      results.push(...games.map(mapIgdbGame));
    }
    return results;
  };

  const findGameBySteamAppId = async (
    steamAppId: string,
  ): Promise<ProviderMediaCandidate | null> => {
    if (!clientId || !clientSecret || !/^\d+$/.test(steamAppId)) return null;
    const externals = await queryIgdb<{ game?: number }[]>(
      "external_games",
      `fields game; where external_game_source = 1 & uid = "${steamAppId}"; limit 1;`,
    );
    const gameId = externals[0]?.game;
    if (!gameId) return null;
    return getGameById(String(gameId));
  };

  return {
    get configured() {
      return Boolean(clientId && clientSecret);
    },
    searchGames,
    getGameById,
    getGamesByIds,
    findGameBySteamAppId,
  };
}
