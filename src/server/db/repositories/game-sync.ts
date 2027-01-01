import { and, desc, eq, gte } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { GameSyncPlatform } from "../../../shared/types.js";
import * as schema from "../schema.js";
import type { DbContext } from "../types.js";

export class GameSyncRepository {
  constructor(private readonly ctx: DbContext) {}

  getGameSyncState(
    platform: GameSyncPlatform,
    externalGameId: string,
  ): schema.GameSyncStateRow | undefined {
    return this.ctx.db
      .select()
      .from(schema.gameSyncState)
      .where(
        and(
          eq(schema.gameSyncState.platform, platform),
          eq(schema.gameSyncState.externalGameId, externalGameId),
        ),
      )
      .get();
  }

  listGameSyncStates(platform: GameSyncPlatform): schema.GameSyncStateRow[] {
    return this.ctx.db
      .select()
      .from(schema.gameSyncState)
      .where(eq(schema.gameSyncState.platform, platform))
      .all();
  }

  countGameSyncStates(platform: GameSyncPlatform): number {
    const row = this.ctx.sqlite
      .prepare(
        "SELECT COUNT(*) AS count FROM game_sync_state WHERE platform = ?",
      )
      .get(platform) as { count: number };
    return row.count;
  }

  getLatestGameSyncTimestamp(platform: GameSyncPlatform): number | null {
    const row = this.ctx.sqlite
      .prepare(
        "SELECT MAX(synced_at) AS latest FROM game_sync_state WHERE platform = ?",
      )
      .get(platform) as { latest: number | null };
    return row.latest ?? null;
  }

  upsertGameSyncState(input: {
    platform: GameSyncPlatform;
    externalGameId: string;
    itemId: string | null;
    gameName: string;
    lastPlaytimeMinutes: number;
    lastPlayedAt: number | null;
    syncedAt: number;
  }): schema.GameSyncStateRow {
    const existing = this.getGameSyncState(
      input.platform,
      input.externalGameId,
    );
    if (existing) {
      const next = {
        itemId: input.itemId ?? existing.itemId,
        gameName: input.gameName || existing.gameName,
        lastPlaytimeMinutes: input.lastPlaytimeMinutes,
        lastPlayedAt: input.lastPlayedAt ?? existing.lastPlayedAt,
        syncedAt: input.syncedAt,
      };
      this.ctx.db
        .update(schema.gameSyncState)
        .set(next)
        .where(eq(schema.gameSyncState.id, existing.id))
        .run();
      return { ...existing, ...next };
    }

    const row: schema.GameSyncStateRow = {
      id: randomUUID(),
      platform: input.platform,
      externalGameId: input.externalGameId,
      itemId: input.itemId,
      gameName: input.gameName,
      lastPlaytimeMinutes: input.lastPlaytimeMinutes,
      lastPlayedAt: input.lastPlayedAt,
      syncedAt: input.syncedAt,
    };
    this.ctx.db.insert(schema.gameSyncState).values(row).run();
    return row;
  }

  findRecentAutoSyncedLog(
    itemId: string,
    source: GameSyncPlatform,
    minUpdatedAt: number,
  ): schema.ConsumptionLogRow | undefined {
    return this.ctx.db
      .select()
      .from(schema.consumptionLogs)
      .where(
        and(
          eq(schema.consumptionLogs.itemId, itemId),
          eq(schema.consumptionLogs.source, source),
          gte(schema.consumptionLogs.updatedAt, minUpdatedAt),
        ),
      )
      .orderBy(desc(schema.consumptionLogs.updatedAt))
      .get();
  }

  getRawGameNowPlaying(): schema.GameNowPlayingRow | undefined {
    return this.ctx.db
      .select()
      .from(schema.gameNowPlaying)
      .where(eq(schema.gameNowPlaying.id, 1))
      .get();
  }

  setGameNowPlaying(input: {
    platform: GameSyncPlatform;
    externalGameId: string | null;
    itemId: string | null;
    gameName: string;
    posterUrl: string | null;
    startedAt: number | null;
    updatedAt: number;
    active: boolean;
  }): void {
    this.ctx.db
      .insert(schema.gameNowPlaying)
      .values({ id: 1, ...input })
      .onConflictDoUpdate({
        target: schema.gameNowPlaying.id,
        set: input,
      })
      .run();
  }
}
