import type {
  GameSyncStatusResponse,
  SyncRunResult,
} from "../../shared/types.js";
import type { ScrobblDatabase } from "../db/index.js";
import type { AppLogger } from "../logger.js";
import type { IgdbProvider } from "../providers/igdb.js";
import type { FetchLike } from "../providers/types.js";
import { createEpicSyncClient, type EpicSyncClient } from "./epic.js";
import { createSteamSyncClient, type SteamSyncClient } from "./steam.js";

const STEAM_LIVE_POLL_MS = 3 * 60 * 1000;

export type GameSyncConfig = {
  steamApiKey?: string;
  steamId?: string;
  intervalMinutes?: number;
  enableScheduler?: boolean;
  fetchImpl?: FetchLike;
};

export type GameSyncService = {
  readonly steam: SteamSyncClient;
  readonly epic: EpicSyncClient;
  readonly intervalMinutes: number;
  syncSteam: (options?: {
    full?: boolean;
    now?: number;
  }) => Promise<SyncRunResult>;
  syncEpic: (now?: number) => Promise<SyncRunResult>;
  pollSteamLive: (now?: number) => Promise<void>;
  getStatus: () => GameSyncStatusResponse;
  start: () => void;
  stop: () => void;
};

export function createGameSyncService(options: {
  db: ScrobblDatabase;
  igdb: IgdbProvider;
  sessionSecret: string;
  defaultTimezone: string;
  logger?: AppLogger;
  config?: GameSyncConfig;
}): GameSyncService {
  const { db, igdb, sessionSecret, defaultTimezone, logger, config } = options;
  const rawInterval = config?.intervalMinutes;
  const intervalMinutes =
    typeof rawInterval === "number" && Number.isFinite(rawInterval)
      ? Math.max(1, Math.min(1440, Math.round(rawInterval)))
      : 15;

  const steam = createSteamSyncClient({
    apiKey: config?.steamApiKey,
    steamId: config?.steamId,
    db,
    igdb,
    defaultTimezone,
    logger,
    fetchImpl: config?.fetchImpl,
  });

  const epic = createEpicSyncClient({
    db,
    sessionSecret,
    igdb,
    defaultTimezone,
    logger,
    fetchImpl: config?.fetchImpl,
  });

  let steamLastError: string | null = null;
  let epicLastError: string | null = null;
  let liveTimer: NodeJS.Timeout | null = null;
  let playtimeTimer: NodeJS.Timeout | null = null;
  let steamSyncRunning = false;
  let epicSyncRunning = false;

  const syncSteam = async (
    syncOptions?: { full?: boolean; now?: number },
  ): Promise<SyncRunResult> => {
    try {
      const result = await steam.syncPlaytime(syncOptions);
      steamLastError = null;
      return result;
    } catch (error) {
      steamLastError =
        error instanceof Error ? error.message : "Steam sync failed";
      throw error;
    }
  };

  const syncEpic = async (now?: number): Promise<SyncRunResult> => {
    try {
      const result = await epic.syncPlaytime(now);
      epicLastError = null;
      return result;
    } catch (error) {
      epicLastError =
        error instanceof Error ? error.message : "Epic sync failed";
      throw error;
    }
  };

  const pollSteamLive = async (now?: number): Promise<void> => {
    if (!steam.configured) return;
    try {
      const live = await steam.pollLiveStatus(now);
      if (live.justStopped && !steamSyncRunning) {
        steamSyncRunning = true;
        try {
          await syncSteam({ full: false, now });
        } finally {
          steamSyncRunning = false;
        }
      }
    } catch (error) {
      steamLastError =
        error instanceof Error ? error.message : "Steam live status poll failed";
      logger?.warn({ err: error, platform: "steam" }, "Steam live status poll failed");
    }
  };

  const runScheduledPlaytimePoll = async (): Promise<void> => {
    if (steam.configured && !steamSyncRunning) {
      steamSyncRunning = true;
      try {
        await syncSteam({ full: false });
      } catch (error) {
        logger?.warn({ err: error, platform: "steam" }, "Scheduled Steam sync failed");
      } finally {
        steamSyncRunning = false;
      }
    }

    const epicInfo = epic.getConnectionInfo();
    if (epicInfo.connected && !epicSyncRunning) {
      epicSyncRunning = true;
      try {
        await syncEpic();
      } catch (error) {
        logger?.warn({ err: error, platform: "epic" }, "Scheduled Epic sync failed");
      } finally {
        epicSyncRunning = false;
      }
    }
  };

  const start = (): void => {
    if (liveTimer || playtimeTimer) return;
    logger?.info({ intervalMinutes }, "Started background game sync scheduler");
    liveTimer = setInterval(() => {
      void pollSteamLive();
    }, STEAM_LIVE_POLL_MS);
    liveTimer.unref();

    playtimeTimer = setInterval(() => {
      void runScheduledPlaytimePoll();
    }, intervalMinutes * 60 * 1000);
    playtimeTimer.unref();
  };

  const stop = (): void => {
    if (liveTimer) {
      clearInterval(liveTimer);
      liveTimer = null;
    }
    if (playtimeTimer) {
      clearInterval(playtimeTimer);
      playtimeTimer = null;
    }
  };

  const getStatus = (): GameSyncStatusResponse => {
    const epicInfo = epic.getConnectionInfo();
    const nowPlaying = db.getNowPlaying().game;
    return {
      intervalMinutes,
      steam: {
        configured: steam.configured,
        steamId: steam.steamId,
        trackedGames: db.countGameSyncStates("steam"),
        lastSyncedAt: db.getLatestGameSyncTimestamp("steam"),
        lastError: steamLastError,
        nowPlaying: nowPlaying?.platform === "steam" ? nowPlaying : null,
      },
      epic: {
        connected: epicInfo.connected,
        accountId: epicInfo.accountId,
        needsReconnect: epicInfo.needsReconnect,
        authorizeUrl: epicInfo.authorizeUrl,
        trackedGames: db.countGameSyncStates("epic"),
        lastSyncedAt: db.getLatestGameSyncTimestamp("epic"),
        lastError: epicLastError,
      },
    };
  };

  return {
    steam,
    epic,
    intervalMinutes,
    syncSteam,
    syncEpic,
    pollSteamLive,
    getStatus,
    start,
    stop,
  };
}
