import {
  fetchWithTimeout,
  parseYear,
  type FetchLike,
  type ProviderMediaCandidate,
} from "./types.js";

const TMDB_BASE = "https://api.themoviedb.org/3";
const TMDB_IMAGE_BASE = "https://image.tmdb.org/t/p/w500";

type TmdbMovieResult = {
  id: number;
  title?: string;
  original_title?: string;
  release_date?: string;
  poster_path?: string | null;
  overview?: string;
};

type TmdbMovieDetail = TmdbMovieResult & {
  runtime?: number | null;
  genres?: { id: number; name: string }[];
  tagline?: string | null;
};

type TmdbTvResult = {
  id: number;
  name?: string;
  original_name?: string;
  first_air_date?: string;
  poster_path?: string | null;
  overview?: string;
};

type TmdbTvDetail = TmdbTvResult & {
  status?: string;
  episode_run_time?: number[];
  last_episode_to_air?: { runtime?: number | null } | null;
  number_of_episodes?: number | null;
  number_of_seasons?: number | null;
  genres?: { id: number; name: string }[];
  seasons?: {
    season_number: number;
    name: string;
    episode_count: number;
    air_date?: string | null;
  }[];
};

export type TmdbProvider = {
  readonly configured: boolean;
  searchMovies: (query: string) => Promise<ProviderMediaCandidate[]>;
  searchTv: (query: string) => Promise<ProviderMediaCandidate[]>;
  getMovieDetail: (externalId: string) => Promise<ProviderMediaCandidate | null>;
  getTvDetail: (externalId: string) => Promise<ProviderMediaCandidate | null>;
};

export function createTmdbProvider(options: {
  apiToken?: string;
  fetchImpl?: FetchLike;
}): TmdbProvider {
  const token = options.apiToken?.trim() || "";
  const fetchImpl = options.fetchImpl ?? fetch;

  const request = async <T>(path: string): Promise<T> => {
    const response = await fetchWithTimeout(fetchImpl, `${TMDB_BASE}${path}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
    });
    if (!response.ok) {
      throw new Error(`TMDB request failed (${response.status})`);
    }
    return (await response.json()) as T;
  };

  const searchMovies = async (
    query: string,
  ): Promise<ProviderMediaCandidate[]> => {
    if (!token) return [];
    const params = new URLSearchParams({
      query,
      include_adult: "false",
      language: "en-US",
      page: "1",
    });
    const data = await request<{ results?: TmdbMovieResult[] }>(
      `/search/movie?${params.toString()}`,
    );
    return (data.results ?? []).slice(0, 10).map((movie) => {
      const title = movie.title?.trim() || movie.original_title?.trim() || "Untitled";
      const original = movie.original_title?.trim() || null;
      return {
        kind: "movie",
        provider: "tmdb",
        externalId: String(movie.id),
        title,
        subtitle: original && original !== title ? original : null,
        year: parseYear(movie.release_date),
        posterUrl: movie.poster_path
          ? `${TMDB_IMAGE_BASE}${movie.poster_path}`
          : null,
        runtimeMinutes: null,
        pageCount: null,
        episodeCount: null,
        metadata: movie.overview ? { overview: movie.overview } : null,
      };
    });
  };

  const searchTv = async (query: string): Promise<ProviderMediaCandidate[]> => {
    if (!token) return [];
    const params = new URLSearchParams({
      query,
      include_adult: "false",
      language: "en-US",
      page: "1",
    });
    const data = await request<{ results?: TmdbTvResult[] }>(
      `/search/tv?${params.toString()}`,
    );
    return (data.results ?? []).slice(0, 10).map((show) => {
      const title = show.name?.trim() || show.original_name?.trim() || "Untitled";
      const original = show.original_name?.trim() || null;
      return {
        kind: "tv",
        provider: "tmdb",
        externalId: String(show.id),
        title,
        subtitle: original && original !== title ? original : null,
        year: parseYear(show.first_air_date),
        posterUrl: show.poster_path
          ? `${TMDB_IMAGE_BASE}${show.poster_path}`
          : null,
        runtimeMinutes: null,
        pageCount: null,
        episodeCount: null,
        metadata: show.overview ? { overview: show.overview } : null,
      };
    });
  };

  const getMovieDetail = async (
    externalId: string,
  ): Promise<ProviderMediaCandidate | null> => {
    if (!token || !/^\d+$/.test(externalId)) return null;
    const movie = await request<TmdbMovieDetail>(
      `/movie/${externalId}?language=en-US`,
    );
    const title = movie.title?.trim() || movie.original_title?.trim() || "Untitled";
    const original = movie.original_title?.trim() || null;
    return {
      kind: "movie",
      provider: "tmdb",
      externalId: String(movie.id),
      title,
      subtitle: original && original !== title ? original : null,
      year: parseYear(movie.release_date),
      posterUrl: movie.poster_path
        ? `${TMDB_IMAGE_BASE}${movie.poster_path}`
        : null,
      runtimeMinutes:
        typeof movie.runtime === "number" && movie.runtime > 0
          ? Math.round(movie.runtime)
          : null,
      pageCount: null,
      episodeCount: null,
      metadata: {
        genres: (movie.genres ?? []).map((g) => g.name),
        tagline: movie.tagline || undefined,
      },
    };
  };

  const getTvDetail = async (
    externalId: string,
  ): Promise<ProviderMediaCandidate | null> => {
    if (!token || !/^\d+$/.test(externalId)) return null;
    const show = await request<TmdbTvDetail>(`/tv/${externalId}?language=en-US`);
    const title = show.name?.trim() || show.original_name?.trim() || "Untitled";
    const original = show.original_name?.trim() || null;
    const isFinished = show.status === "Ended" || show.status === "Canceled";
    const runtimes = (show.episode_run_time ?? []).filter(
      (n): n is number => typeof n === "number" && n > 0,
    );
    const runtimeMinutes =
      runtimes.length > 0
        ? Math.round(runtimes.reduce((a, b) => a + b, 0) / runtimes.length)
        : typeof show.last_episode_to_air?.runtime === "number" &&
            show.last_episode_to_air.runtime > 0
          ? Math.round(show.last_episode_to_air.runtime)
          : null;
    return {
      kind: "tv",
      provider: "tmdb",
      externalId: String(show.id),
      title,
      subtitle: original && original !== title ? original : null,
      year: parseYear(show.first_air_date),
      posterUrl: show.poster_path
        ? `${TMDB_IMAGE_BASE}${show.poster_path}`
        : null,
      runtimeMinutes,
      pageCount: null,
      episodeCount:
        isFinished &&
        typeof show.number_of_episodes === "number" &&
        show.number_of_episodes > 0
          ? show.number_of_episodes
          : null,
      metadata: {
        status: show.status || undefined,
        genres: (show.genres ?? []).map((g) => g.name),
        seasons: (show.seasons ?? []).map((s) => ({
          seasonNumber: s.season_number,
          name: s.name,
          episodeCount: s.episode_count,
        })),
      },
    };
  };

  return {
    get configured() {
      return Boolean(token);
    },
    searchMovies,
    searchTv,
    getMovieDetail,
    getTvDetail,
  };
}
