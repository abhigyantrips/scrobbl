import type {
  GameSyncPlatform,
  MediaItem,
  SyncRunResult,
} from "../../shared/types.js";
import type { ScrobblDatabase } from "../database.js";
import { formatDateInTimezone } from "../dates.js";

export const SESSION_COALESCE_WINDOW_MS = 60 * 60 * 1000;

export type GamePlaytimeSnapshot = {
  externalGameId: string;
  gameName: string;
  playtimeMinutes: number;
  lastPlayedAt?: number | null;
  resolveMediaItem: () => Promise<MediaItem>;
};

export async function processGamePlaytimeSnapshots(options: {
  db: ScrobblDatabase;
  platform: GameSyncPlatform;
  snapshots: GamePlaytimeSnapshot[];
  defaultTimezone: string;
  now?: number;
  coalesceWindowMs?: number;
}): Promise<SyncRunResult> {
  const { db, platform, snapshots, defaultTimezone } = options;
  const now = options.now ?? Date.now();
  const coalesceWindowMs =
    options.coalesceWindowMs ?? SESSION_COALESCE_WINDOW_MS;
  const timezone = db.getProfileSettings(defaultTimezone).timezone;

  let baselineCount = 0;
  let updatedCount = 0;
  let sessionsCreated = 0;
  let sessionsCoalesced = 0;
  let totalDeltaMinutes = 0;

  for (const snap of snapshots) {
    const currentMinutes = Math.max(0, Math.floor(snap.playtimeMinutes));
    const lastPlayedAt =
      snap.lastPlayedAt && snap.lastPlayedAt > 0 ? snap.lastPlayedAt : null;

    const existing = db.getGameSyncState(platform, snap.externalGameId);

    // 1. Initial baseline — record cumulative playtime without creating a fake historical log
    if (!existing) {
      db.upsertGameSyncState({
        platform,
        externalGameId: snap.externalGameId,
        itemId: null,
        gameName: snap.gameName,
        lastPlaytimeMinutes: currentMinutes,
        lastPlayedAt,
        syncedAt: now,
      });
      baselineCount += 1;
      continue;
    }

    // 2. No increase — just refresh syncedAt and gameName
    if (currentMinutes <= existing.lastPlaytimeMinutes) {
      db.upsertGameSyncState({
        platform,
        externalGameId: snap.externalGameId,
        itemId: existing.itemId,
        gameName: snap.gameName || existing.gameName,
        lastPlaytimeMinutes: existing.lastPlaytimeMinutes,
        lastPlayedAt: lastPlayedAt ?? existing.lastPlayedAt,
        syncedAt: now,
      });
      continue;
    }

    // 3. Playtime increased — compute delta and resolve MediaItem
    const delta = currentMinutes - existing.lastPlaytimeMinutes;
    let item: MediaItem | null = existing.itemId
      ? db.getMediaItemById(existing.itemId)
      : null;
    if (!item) {
      item = await snap.resolveMediaItem();
    }

    // Check 60-minute coalescing window for an auto-synced session of the same game & platform
    const recentLog = db.findRecentAutoSyncedLog(
      item.id,
      platform,
      now - coalesceWindowMs,
    );

    if (recentLog) {
      db.updateConsumptionLog(
        recentLog.id,
        {
          durationMinutes: (recentLog.durationMinutes ?? 0) + delta,
        },
        now,
      );
      sessionsCoalesced += 1;
    } else {
      const loggedAt = lastPlayedAt ?? now;
      const loggedDate = formatDateInTimezone(loggedAt, timezone);
      db.createConsumptionLog(
        {
          itemId: item.id,
          kind: "game",
          loggedAt,
          loggedDate,
          durationMinutes: delta,
          progressPercent: null,
          season: null,
          epStart: null,
          epEnd: null,
          pageStart: null,
          pageEnd: null,
          pagesRead: null,
          rating: null,
          note: null,
          tags: [],
          source: platform,
        },
        now,
      );
      sessionsCreated += 1;
    }

    db.upsertGameSyncState({
      platform,
      externalGameId: snap.externalGameId,
      itemId: item.id,
      gameName: snap.gameName || existing.gameName,
      lastPlaytimeMinutes: currentMinutes,
      lastPlayedAt: lastPlayedAt ?? existing.lastPlayedAt,
      syncedAt: now,
    });

    updatedCount += 1;
    totalDeltaMinutes += delta;
  }

  return {
    platform,
    baselineCount,
    updatedCount,
    sessionsCreated,
    sessionsCoalesced,
    totalDeltaMinutes,
    syncedAt: now,
  };
}
