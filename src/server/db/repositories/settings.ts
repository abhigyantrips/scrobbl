import { and, desc, eq, isNull } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import {
  LIBRARY_SECTIONS,
  type ApiTokenSummary,
  type LibrarySection,
  type ProfileSettings,
  type TokenScope,
} from "../../../shared/types.js";
import { resolveTimezone } from "../../dates.js";
import * as schema from "../schema.js";
import type { DbContext } from "../types.js";

export class SettingsRepository {
  constructor(private readonly ctx: DbContext) {}

  findActiveTokenByHash(tokenHash: string): schema.ApiTokenRow | undefined {
    return this.ctx.db
      .select()
      .from(schema.apiTokens)
      .where(
        and(
          eq(schema.apiTokens.tokenHash, tokenHash),
          isNull(schema.apiTokens.revokedAt),
        ),
      )
      .get();
  }

  touchTokenLastUsed(id: string, now = Date.now()): void {
    this.ctx.db
      .update(schema.apiTokens)
      .set({ lastUsedAt: now })
      .where(eq(schema.apiTokens.id, id))
      .run();
  }

  getSetting<T = unknown>(key: string): T | null {
    const row = this.ctx.db
      .select()
      .from(schema.appSettings)
      .where(eq(schema.appSettings.key, key))
      .get();
    if (!row) return null;
    try {
      return JSON.parse(row.valueJson) as T;
    } catch {
      return null;
    }
  }

  setSetting(key: string, value: unknown, now = Date.now()): void {
    const valueJson = JSON.stringify(value);
    this.ctx.db
      .insert(schema.appSettings)
      .values({ key, valueJson, updatedAt: now })
      .onConflictDoUpdate({
        target: schema.appSettings.key,
        set: { valueJson, updatedAt: now },
      })
      .run();
  }

  deleteSetting(key: string): void {
    this.ctx.db
      .delete(schema.appSettings)
      .where(eq(schema.appSettings.key, key))
      .run();
  }

  listApiTokens(): ApiTokenSummary[] {
    const rows = this.ctx.db
      .select()
      .from(schema.apiTokens)
      .orderBy(desc(schema.apiTokens.createdAt))
      .all();
    return rows.map((row) => ({
      id: row.id,
      label: row.label,
      scope: row.scope,
      tokenPrefix: row.tokenPrefix,
      createdAt: row.createdAt,
      lastUsedAt: row.lastUsedAt,
      revokedAt: row.revokedAt,
    }));
  }

  createApiTokenRecord(
    input: {
      label: string;
      scope: TokenScope;
      tokenHash: string;
      tokenPrefix: string;
    },
    now = Date.now(),
  ): ApiTokenSummary {
    const id = randomUUID();
    const row: schema.ApiTokenRow = {
      id,
      label: input.label,
      scope: input.scope,
      tokenHash: input.tokenHash,
      tokenPrefix: input.tokenPrefix,
      createdAt: now,
      lastUsedAt: null,
      revokedAt: null,
    };
    this.ctx.db.insert(schema.apiTokens).values(row).run();
    return {
      id: row.id,
      label: row.label,
      scope: row.scope,
      tokenPrefix: row.tokenPrefix,
      createdAt: row.createdAt,
      lastUsedAt: row.lastUsedAt,
      revokedAt: row.revokedAt,
    };
  }

  revokeApiToken(id: string, now = Date.now()): boolean {
    const info = this.ctx.db
      .update(schema.apiTokens)
      .set({ revokedAt: now })
      .where(
        and(eq(schema.apiTokens.id, id), isNull(schema.apiTokens.revokedAt)),
      )
      .run();
    return info.changes > 0;
  }

  getProfileSettings(defaultTimezone = "UTC"): ProfileSettings {
    const stored = this.getSetting<Partial<ProfileSettings>>("profile");
    const rawVisible = Array.isArray(stored?.visibleLibraries)
      ? stored.visibleLibraries.filter((s): s is LibrarySection =>
          (LIBRARY_SECTIONS as readonly string[]).includes(s),
        )
      : null;
    const visibleLibraries: LibrarySection[] =
      rawVisible !== null
        ? LIBRARY_SECTIONS.filter((s) => rawVisible.includes(s))
        : [...LIBRARY_SECTIONS];
    return {
      displayName: stored?.displayName?.trim() || "Scrobbl",
      username: stored?.username?.trim() || "owner",
      bio: stored?.bio ?? "",
      timezone: resolveTimezone(stored?.timezone || defaultTimezone),
      hideIgnoredItems: Boolean(stored?.hideIgnoredItems),
      visibleLibraries,
    };
  }

  updateProfileSettings(
    patch: Partial<ProfileSettings>,
    defaultTimezone = "UTC",
    now = Date.now(),
  ): ProfileSettings {
    const current = this.getProfileSettings(defaultTimezone);
    const nextVisible =
      patch.visibleLibraries !== undefined
        ? LIBRARY_SECTIONS.filter((s) => patch.visibleLibraries!.includes(s))
        : current.visibleLibraries;
    const next: ProfileSettings = {
      displayName: patch.displayName ?? current.displayName,
      username: patch.username ?? current.username,
      bio: patch.bio ?? current.bio,
      timezone: patch.timezone
        ? resolveTimezone(patch.timezone)
        : current.timezone,
      hideIgnoredItems:
        patch.hideIgnoredItems !== undefined
          ? Boolean(patch.hideIgnoredItems)
          : current.hideIgnoredItems,
      visibleLibraries: nextVisible,
    };
    this.setSetting("profile", next, now);
    return next;
  }

  getInstanceCounts(): {
    mediaItemsCount: number;
    consumptionLogsCount: number;
    musicListensCount: number;
    activeTokensCount: number;
  } {
    const row = this.ctx.sqlite
      .prepare(
        `SELECT
          (SELECT COUNT(*) FROM media_items) AS mediaItemsCount,
          (SELECT COUNT(*) FROM consumption_logs) AS consumptionLogsCount,
          (SELECT COUNT(*) FROM music_listens) AS musicListensCount,
          (SELECT COUNT(*) FROM api_tokens WHERE revoked_at IS NULL) AS activeTokensCount`,
      )
      .get() as {
      mediaItemsCount: number;
      consumptionLogsCount: number;
      musicListensCount: number;
      activeTokensCount: number;
    };
    return row;
  }
}
