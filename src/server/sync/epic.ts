import type { MediaItem, SyncRunResult } from "../../shared/types.js";
import { decryptJson, encryptJson } from "../crypto.js";
import type { ScrobblDatabase } from "../database.js";
import type { IgdbProvider } from "../providers/igdb.js";
import { fetchWithTimeout, type FetchLike } from "../providers/types.js";
import {
  processGamePlaytimeSnapshots,
  type GamePlaytimeSnapshot,
} from "./diff-engine.js";

const EPIC_CLIENT_ID = "34a02cf8f4414e29b15921876da36f9a";
const EPIC_CLIENT_SECRET = "daafbccc737745039dffe53d94fc76cf";
const EPIC_USER_AGENT =
  "UELauncher/14.6.2-24136270+++Portal+Release-Live Windows/10.0.19041.1.256.64bit";
const EPIC_OAUTH_TOKEN_URL =
  "https://account-public-service-prod03.ol.epicgames.com/account/api/oauth/token";
const EPIC_LIBRARY_BASE =
  "https://library-service.live.use1a.on.epicgames.com/library/api/public";
const EPIC_SETTINGS_KEY = "epic_auth";

export const EPIC_AUTHORIZE_URL =
  `https://www.epicgames.com/id/login?redirectUrl=${encodeURIComponent(
    `https://www.epicgames.com/id/api/redirect?clientId=${EPIC_CLIENT_ID}&responseType=code`,
  )}`;

type StoredEpicAuth = {
  accountId: string;
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  needsReconnect: boolean;
};

type EpicOAuthTokenResponse = {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  expires_at?: string;
  account_id?: string;
  errorCode?: string;
  errorMessage?: string;
};

type EpicPlaytimeRecord = {
  artifactId?: string;
  totalTime?: number;
};

type EpicLibraryItemRecord = {
  artifactId?: string;
  appName?: string;
  catalogItemId?: string;
  namespace?: string;
  metadata?: {
    title?: string;
  };
};

export type EpicConnectionInfo = {
  connected: boolean;
  accountId: string | null;
  needsReconnect: boolean;
  authorizeUrl: string;
};

export type EpicSyncClient = {
  getConnectionInfo: () => EpicConnectionInfo;
  connectWithCode: (
    authorizationCode: string,
    now?: number,
  ) => Promise<EpicConnectionInfo>;
  disconnect: () => void;
  syncPlaytime: (now?: number) => Promise<SyncRunResult>;
};

function epicBasicAuthHeader(): string {
  return `Basic ${Buffer.from(`${EPIC_CLIENT_ID}:${EPIC_CLIENT_SECRET}`, "utf8").toString("base64")}`;
}

export function extractEpicAuthorizationCode(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as { authorizationCode?: unknown };
      if (typeof parsed.authorizationCode === "string" && parsed.authorizationCode.trim()) {
        return parsed.authorizationCode.trim();
      }
    } catch {
      // fall through
    }
  }
  const urlMatch = trimmed.match(/[?&]code=([^&\s"]+)/);
  if (urlMatch?.[1]) {
    return decodeURIComponent(urlMatch[1]).trim();
  }
  return trimmed.replace(/^["']+|["']+$/g, "").trim();
}

export function createEpicSyncClient(options: {
  db: ScrobblDatabase;
  sessionSecret: string;
  igdb: IgdbProvider;
  defaultTimezone: string;
  fetchImpl?: FetchLike;
}): EpicSyncClient {
  const { db, sessionSecret, igdb, defaultTimezone } = options;
  const fetchImpl = options.fetchImpl ?? fetch;

  const loadAuth = (): StoredEpicAuth | null => {
    const raw = db.getSetting(EPIC_SETTINGS_KEY);
    if (!raw) return null;
    return decryptJson<StoredEpicAuth>(raw, sessionSecret);
  };

  const saveAuth = (auth: StoredEpicAuth, now = Date.now()): void => {
    db.setSetting(EPIC_SETTINGS_KEY, encryptJson(auth, sessionSecret), now);
  };

  const getConnectionInfo = (): EpicConnectionInfo => {
    const auth = loadAuth();
    return {
      connected: Boolean(auth && auth.accountId && !auth.needsReconnect),
      accountId: auth?.accountId ?? null,
      needsReconnect: Boolean(auth?.needsReconnect),
      authorizeUrl: EPIC_AUTHORIZE_URL,
    };
  };

  const exchangeToken = async (
    params: URLSearchParams,
    now = Date.now(),
  ): Promise<StoredEpicAuth> => {
    const response = await fetchWithTimeout(fetchImpl, EPIC_OAUTH_TOKEN_URL, {
      method: "POST",
      headers: {
        Authorization: epicBasicAuthHeader(),
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
        "User-Agent": EPIC_USER_AGENT,
      },
      body: params.toString(),
    });

    const data = (await response
      .json()
      .catch(() => ({}))) as EpicOAuthTokenResponse;

    if (!response.ok) {
      const detail = data.errorMessage || data.errorCode;
      const err = new Error(
        detail
          ? `Epic OAuth failed (${response.status}): ${detail}`
          : `Epic OAuth request failed (${response.status})`,
      ) as Error & { statusCode?: number };
      err.statusCode = response.status;
      throw err;
    }

    if (!data.access_token || !data.refresh_token || !data.account_id) {
      throw new Error("Epic OAuth response missing required token fields");
    }

    const expiresAt = data.expires_at
      ? Date.parse(data.expires_at)
      : now + Math.max(300, Number(data.expires_in || 7200)) * 1000;

    return {
      accountId: data.account_id,
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresAt: Number.isFinite(expiresAt) ? expiresAt : now + 7200_000,
      needsReconnect: false,
    };
  };

  const connectWithCode = async (
    authorizationCode: string,
    now = Date.now(),
  ): Promise<EpicConnectionInfo> => {
    const code = extractEpicAuthorizationCode(authorizationCode);
    const params = new URLSearchParams({
      grant_type: "authorization_code",
      code,
      token_type: "eg1",
    });
    const auth = await exchangeToken(params, now);
    saveAuth(auth, now);
    return getConnectionInfo();
  };

  const disconnect = (): void => {
    db.deleteSetting(EPIC_SETTINGS_KEY);
  };

  const getValidAuth = async (
    now = Date.now(),
    forceRefresh = false,
  ): Promise<StoredEpicAuth> => {
    const auth = loadAuth();
    if (!auth) {
      throw new Error("Epic Games is not connected");
    }
    if (auth.needsReconnect) {
      throw new Error("Epic Games: Reconnect needed");
    }
    if (!forceRefresh && auth.expiresAt - 120_000 > now) {
      return auth;
    }

    try {
      const refreshed = await exchangeToken(
        new URLSearchParams({
          grant_type: "refresh_token",
          refresh_token: auth.refreshToken,
          token_type: "eg1",
        }),
        now,
      );
      saveAuth(refreshed, now);
      return refreshed;
    } catch (error) {
      const statusCode = (error as { statusCode?: number }).statusCode;
      if (statusCode === 400 || statusCode === 401) {
        saveAuth({ ...auth, needsReconnect: true }, now);
        throw new Error("Epic Games: Reconnect needed");
      }
      throw error;
    }
  };

  const fetchEpicJson = async <T>(
    url: string,
    auth: StoredEpicAuth,
    now: number,
    retried = false,
  ): Promise<{ data: T; auth: StoredEpicAuth }> => {
    const response = await fetchWithTimeout(fetchImpl, url, {
      headers: {
        Authorization: `Bearer ${auth.accessToken}`,
        Accept: "application/json",
        "User-Agent": EPIC_USER_AGENT,
      },
    });
    if (response.status === 401 && !retried) {
      const refreshed = await getValidAuth(now, true);
      return fetchEpicJson<T>(url, refreshed, now, true);
    }
    if (!response.ok) {
      throw new Error(`Epic Library API request failed (${response.status})`);
    }
    return { data: (await response.json()) as T, auth };
  };

  const resolveEpicTitles = async (
    artifactIds: string[],
    auth: StoredEpicAuth,
    now: number,
  ): Promise<Map<string, string>> => {
    const titles = new Map<string, string>();
    const missing = new Set<string>();

    for (const artifactId of artifactIds) {
      const existing = db.getGameSyncState("epic", artifactId);
      if (existing?.gameName && existing.gameName !== artifactId) {
        titles.set(artifactId, existing.gameName);
      } else {
        missing.add(artifactId);
      }
    }

    if (missing.size === 0) return titles;

    try {
      const { data } = await fetchEpicJson<{
        records?: EpicLibraryItemRecord[];
      }>(`${EPIC_LIBRARY_BASE}/items?includeMetadata=true`, auth, now);

      for (const rec of data.records ?? []) {
        if (!rec.artifactId) continue;
        const name =
          rec.metadata?.title?.trim() || rec.appName?.trim() || rec.artifactId;
        titles.set(rec.artifactId, name);
      }
    } catch {
      // Fallback to artifactId if library metadata endpoint fails
    }

    return titles;
  };

  const resolveEpicMediaItem = async (
    artifactId: string,
    gameName: string,
  ): Promise<MediaItem> => {
    const existingManual = db.findMediaItemByExternal(
      "manual",
      "game",
      `epic:${artifactId}`,
    );
    if (existingManual) return existingManual;

    if (igdb.configured && gameName && gameName !== artifactId) {
      try {
        const candidates = await igdb.searchGames(gameName);
        const exact =
          candidates.find(
            (c) => c.title.toLowerCase() === gameName.toLowerCase(),
          ) ?? candidates[0];
        if (exact) {
          return db.upsertMediaItem({
            kind: "game",
            provider: "igdb",
            externalId: exact.externalId,
            title: exact.title,
            subtitle: exact.subtitle,
            year: exact.year,
            posterUrl: exact.posterUrl,
            metadata: {
              ...(exact.metadata ?? {}),
              epicArtifactId: artifactId,
            },
          });
        }
      } catch {
        // Fallback cleanly to manual item
      }
    }

    return db.upsertMediaItem({
      kind: "game",
      provider: "manual",
      externalId: `epic:${artifactId}`,
      title: gameName || artifactId,
      metadata: { epicArtifactId: artifactId },
    });
  };

  const syncPlaytime = async (now = Date.now()): Promise<SyncRunResult> => {
    const auth = await getValidAuth(now);
    const { data: playtimeRows, auth: activeAuth } = await fetchEpicJson<
      EpicPlaytimeRecord[]
    >(
      `${EPIC_LIBRARY_BASE}/playtime/account/${encodeURIComponent(auth.accountId)}/all`,
      auth,
      now,
    );

    const validRows = (Array.isArray(playtimeRows) ? playtimeRows : []).filter(
      (r): r is { artifactId: string; totalTime: number } =>
        typeof r.artifactId === "string" &&
        r.artifactId.length > 0 &&
        typeof r.totalTime === "number",
    );

    const titleMap = await resolveEpicTitles(
      validRows.map((r) => r.artifactId),
      activeAuth,
      now,
    );

    const snapshots: GamePlaytimeSnapshot[] = validRows.map((row) => {
      const gameName = titleMap.get(row.artifactId) ?? row.artifactId;
      return {
        externalGameId: row.artifactId,
        gameName,
        playtimeMinutes: Math.floor(row.totalTime / 60),
        lastPlayedAt: null,
        resolveMediaItem: () => resolveEpicMediaItem(row.artifactId, gameName),
      };
    });

    return processGamePlaytimeSnapshots({
      db,
      platform: "epic",
      snapshots,
      defaultTimezone,
      now,
    });
  };

  return {
    getConnectionInfo,
    connectWithCode,
    disconnect,
    syncPlaytime,
  };
}
