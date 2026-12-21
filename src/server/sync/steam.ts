import type { MediaItem, SyncRunResult } from "../../shared/types.js";
import type { ScrobblDatabase } from "../database.js";
import type { IgdbProvider } from "../providers/igdb.js";
import { fetchWithTimeout, type FetchLike } from "../providers/types.js";
import {
  processGamePlaytimeSnapshots,
  type GamePlaytimeSnapshot,
} from "./diff-engine.js";

const STEAM_API_BASE = "https://api.steampowered.com";

type SteamPlayerSummary = {
  steamid?: string;
  gameid?: string;
  gameextrainfo?: string;
};

type SteamGameRecord = {
  appid: number;
  name?: string;
  playtime_forever?: number;
  playtime_2weeks?: number;
  rtime_last_played?: number;
};

export type SteamLiveStatusResult = {
  active: boolean;
  gameId: string | null;
  gameName: string | null;
  justStopped: boolean;
};

export type SteamSyncClient = {
  readonly configured: boolean;
  readonly steamId: string | null;
  pollLiveStatus: (now?: number) => Promise<SteamLiveStatusResult>;
  syncPlaytime: (options?: {
    full?: boolean;
    now?: number;
  }) => Promise<SyncRunResult>;
};

export function steamCoverUrl(appId: string): string {
  return `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/library_600x900_2x.jpg`;
}

export function createSteamSyncClient(options: {
  apiKey?: string;
  steamId?: string;
  db: ScrobblDatabase;
  igdb: IgdbProvider;
  defaultTimezone: string;
  fetchImpl?: FetchLike;
}): SteamSyncClient {
  const apiKey = options.apiKey?.trim() || "";
  const steamId = options.steamId?.trim() || "";
  const fetchImpl = options.fetchImpl ?? fetch;
  const { db, igdb, defaultTimezone } = options;

  const isConfigured = () => Boolean(apiKey && steamId);

  const requestSteam = async <T>(path: string): Promise<T> => {
    const response = await fetchWithTimeout(
      fetchImpl,
      `${STEAM_API_BASE}${path}`,
      { headers: { Accept: "application/json" } },
    );
    if (!response.ok) {
      throw new Error(`Steam API request failed (${response.status})`);
    }
    return (await response.json()) as T;
  };

  const resolveSteamMediaItem = async (
    appId: string,
    gameName: string,
  ): Promise<MediaItem> => {
    const existingManual = db.findMediaItemByExternal(
      "manual",
      "game",
      `steam:${appId}`,
    );
    if (existingManual) return existingManual;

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
      } catch {
        // Fall back cleanly to Steam metadata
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
  };

  const pollLiveStatus = async (
    now = Date.now(),
  ): Promise<SteamLiveStatusResult> => {
    if (!isConfigured()) {
      return { active: false, gameId: null, gameName: null, justStopped: false };
    }

    const params = new URLSearchParams({
      key: apiKey,
      steamids: steamId,
      format: "json",
    });
    const data = await requestSteam<{
      response?: { players?: SteamPlayerSummary[] };
    }>(`/ISteamUser/GetPlayerSummaries/v2/?${params.toString()}`);

    const player = data.response?.players?.[0];
    const current = db.getRawGameNowPlaying();
    const wasActiveSteam = Boolean(
      current && current.active && current.platform === "steam",
    );

    const gameId = player?.gameid?.trim() || null;
    const gameName = player?.gameextrainfo?.trim() || null;

    if (gameId && gameName) {
      const state = db.getGameSyncState("steam", gameId);
      const item = state?.itemId
        ? db.getMediaItemById(state.itemId)
        : db.findMediaItemByExternal("manual", "game", `steam:${gameId}`);
      const sameGame =
        wasActiveSteam && current?.externalGameId === gameId;

      db.setGameNowPlaying({
        platform: "steam",
        externalGameId: gameId,
        itemId: item?.id ?? state?.itemId ?? null,
        gameName: item ? item.title : gameName,
        posterUrl: item ? item.posterUrl : steamCoverUrl(gameId),
        startedAt: sameGame ? (current?.startedAt ?? now) : now,
        updatedAt: now,
        active: true,
      });

      return {
        active: true,
        gameId,
        gameName: item ? item.title : gameName,
        justStopped: false,
      };
    }

    if (wasActiveSteam) {
      db.setGameNowPlaying({
        platform: "steam",
        externalGameId: current?.externalGameId ?? null,
        itemId: current?.itemId ?? null,
        gameName: current?.gameName ?? "",
        posterUrl: current?.posterUrl ?? null,
        startedAt: current?.startedAt ?? null,
        updatedAt: now,
        active: false,
      });
    }

    return {
      active: false,
      gameId: null,
      gameName: null,
      justStopped: wasActiveSteam,
    };
  };

  const syncPlaytime = async (
    syncOptions?: { full?: boolean; now?: number },
  ): Promise<SyncRunResult> => {
    const now = syncOptions?.now ?? Date.now();
    if (!isConfigured()) {
      throw new Error("Steam sync is not configured (set STEAM_API_KEY and STEAM_ID)");
    }

    const hasBaseline = db.countGameSyncStates("steam") > 0;
    const runFull = Boolean(syncOptions?.full) || !hasBaseline;

    const gamesByAppId = new Map<string, SteamGameRecord>();

    if (runFull) {
      const ownedParams = new URLSearchParams({
        key: apiKey,
        steamid: steamId,
        include_appinfo: "1",
        include_played_free_games: "1",
        format: "json",
      });
      const owned = await requestSteam<{
        response?: { games?: SteamGameRecord[] };
      }>(`/IPlayerService/GetOwnedGames/v1/?${ownedParams.toString()}`);

      for (const game of owned.response?.games ?? []) {
        gamesByAppId.set(String(game.appid), game);
      }
    }

    const recentParams = new URLSearchParams({
      key: apiKey,
      steamid: steamId,
      format: "json",
    });
    try {
      const recent = await requestSteam<{
        response?: { games?: SteamGameRecord[] };
      }>(`/IPlayerService/GetRecentlyPlayedGames/v1/?${recentParams.toString()}`);
      for (const game of recent.response?.games ?? []) {
        const key = String(game.appid);
        const existing = gamesByAppId.get(key);
        if (!existing || (game.playtime_forever ?? 0) >= (existing.playtime_forever ?? 0)) {
          gamesByAppId.set(key, {
            ...existing,
            ...game,
            name: game.name || existing?.name,
            rtime_last_played:
              game.rtime_last_played ?? existing?.rtime_last_played,
          });
        }
      }
    } catch (error) {
      if (!runFull) throw error;
    }

    const snapshots: GamePlaytimeSnapshot[] = Array.from(
      gamesByAppId.entries(),
    ).map(([appId, game]) => ({
      externalGameId: appId,
      gameName: game.name?.trim() || `Steam App ${appId}`,
      playtimeMinutes: game.playtime_forever ?? 0,
      lastPlayedAt:
        typeof game.rtime_last_played === "number" &&
        game.rtime_last_played > 0
          ? game.rtime_last_played * 1000
          : null,
      resolveMediaItem: () =>
        resolveSteamMediaItem(appId, game.name?.trim() || `Steam App ${appId}`),
    }));

    return processGamePlaytimeSnapshots({
      db,
      platform: "steam",
      snapshots,
      defaultTimezone,
      now,
    });
  };

  return {
    get configured() {
      return isConfigured();
    },
    get steamId() {
      return steamId || null;
    },
    pollLiveStatus,
    syncPlaytime,
  };
}
