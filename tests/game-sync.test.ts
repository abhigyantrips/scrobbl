import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildApp } from "../src/server/app.js";
import type { FetchLike } from "../src/server/providers/index.js";

const TEST_PASSWORD = "test-admin-password-123";
const TEST_SECRET = "0123456789abcdef0123456789abcdef";

function makeTempDir(prefix = "scrobbl-gamesync-") {
  return mkdtempSync(join(tmpdir(), prefix));
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

async function loginAsAdmin(
  app: Awaited<ReturnType<typeof buildApp>>,
): Promise<string> {
  const login = await app.inject({
    method: "POST",
    url: "/api/auth/login",
    payload: { password: TEST_PASSWORD },
  });
  assert.equal(login.statusCode, 200);
  return (login.headers["set-cookie"] as string).split(";")[0];
}

test("Steam sync: initial baseline creates no logs, deltas create & coalesce within 60 min, >60 min starts new session, IGDB AppID resolution, live Now Playing", async (t) => {
  const dir = makeTempDir();
  let hadesMinutes = 400;
  let currentLiveGame: { id: string; name: string } | null = {
    id: "1145350",
    name: "Hades II",
  };
  let igdbExternalLookups = 0;
  let lastExternalGamesQuery = "";
  let lastIgdbGamesQuery = "";

  const mockFetch: FetchLike = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();

    if (url.includes("/ISteamUser/GetPlayerSummaries/v2/")) {
      return jsonResponse({
        response: {
          players: [
            {
              steamid: "76561198000000001",
              ...(currentLiveGame
                ? {
                    gameid: currentLiveGame.id,
                    gameextrainfo: currentLiveGame.name,
                  }
                : {}),
            },
          ],
        },
      });
    }

    if (url.includes("/IPlayerService/GetOwnedGames/v1/")) {
      return jsonResponse({
        response: {
          games: [
            {
              appid: 1145350,
              name: "Hades II",
              playtime_forever: hadesMinutes,
              rtime_last_played: Math.floor(Date.UTC(2026, 11, 18, 12, 0, 0) / 1000),
            },
            {
              appid: 620,
              name: "Portal 2",
              playtime_forever: 720,
              rtime_last_played: Math.floor(Date.UTC(2025, 0, 10, 12, 0, 0) / 1000),
            },
          ],
        },
      });
    }

    if (url.includes("/IPlayerService/GetRecentlyPlayedGames/v1/")) {
      return jsonResponse({
        response: {
          games: [
            {
              appid: 1145350,
              name: "Hades II",
              playtime_forever: hadesMinutes,
              playtime_2weeks: hadesMinutes,
            },
          ],
        },
      });
    }

    if (url.startsWith("https://id.twitch.tv/oauth2/token")) {
      return jsonResponse({ access_token: "twitch-abc", expires_in: 3600 });
    }

    if (url === "https://api.igdb.com/v4/external_games") {
      igdbExternalLookups += 1;
      lastExternalGamesQuery = String(init?.body ?? "");
      return jsonResponse([{ game: 228530 }]);
    }

    if (url === "https://api.igdb.com/v4/games") {
      lastIgdbGamesQuery = String(init?.body ?? "");
      return jsonResponse([
        {
          id: 228530,
          name: "Hades II",
          slug: "hades-ii",
          url: "https://www.igdb.com/games/hades-ii",
          first_release_date: 1715040000,
          cover: { image_id: "co84x9" },
          genres: [{ name: "Roguelike" }],
          platforms: [{ name: "PC" }],
        },
      ]);
    }

    return jsonResponse({ error: `Unexpected URL: ${url}` }, 404);
  };

  const app = await buildApp({
    databasePath: join(dir, "test.db"),
    adminPassword: TEST_PASSWORD,
    sessionSecret: TEST_SECRET,
    timezone: "Asia/Kolkata",
    providers: {
      twitchClientId: "tid",
      twitchClientSecret: "tsec",
      fetchImpl: mockFetch,
    },
    gameSync: {
      steamApiKey: "fake-steam-key",
      steamId: "76561198000000001",
      fetchImpl: mockFetch,
    },
    enableArtworkLookup: false,
    serveStatic: false,
  });
  t.after(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const cookie = await loginAsAdmin(app);
  const t0 = Date.UTC(2026, 11, 18, 12, 0, 0);

  // 1. Live Now Playing poll shows Hades II
  await app.gameSync.pollSteamLive(t0);
  const live1 = await app.inject({
    url: "/api/v1/now-playing",
    headers: { cookie },
  });
  assert.equal(live1.statusCode, 200);
  assert.equal(live1.json().game.gameName, "Hades II");
  assert.equal(
    live1.json().game.externalUrl,
    "https://store.steampowered.com/app/1145350",
  );

  // 2. First playtime sync establishes baselines WITHOUT creating fake backlog logs
  const baseRun = await app.gameSync.syncSteam({ full: true, now: t0 });
  assert.equal(baseRun.baselineCount, 2);
  assert.equal(baseRun.sessionsCreated, 0);
  assert.equal(baseRun.totalDeltaMinutes, 0);

  const diaryAfterBase = await app.inject({
    url: "/api/v1/diary",
    headers: { cookie },
  });
  assert.equal(diaryAfterBase.json().totalCount, 0);

  // 3. Play 35 minutes -> creates first dated session and resolves IGDB metadata
  hadesMinutes = 435;
  const delta1 = await app.gameSync.syncSteam({
    full: false,
    now: t0 + 35 * 60_000,
  });
  assert.equal(delta1.sessionsCreated, 1);
  assert.equal(delta1.sessionsCoalesced, 0);
  assert.equal(delta1.totalDeltaMinutes, 35);
  assert.equal(igdbExternalLookups, 1);

  // 4. Play 25 more minutes 25 minutes later (< 60 min) -> coalesces into the SAME session (60 min total)
  hadesMinutes = 460;
  const delta2 = await app.gameSync.syncSteam({
    full: false,
    now: t0 + 60 * 60_000,
  });
  assert.equal(delta2.sessionsCreated, 0);
  assert.equal(delta2.sessionsCoalesced, 1);
  assert.equal(delta2.totalDeltaMinutes, 25);

  // 5. Stop playing -> pollSteamLive detects stop & immediately triggers sync for final +10 min (still < 60 min -> coalesces to 70 min)
  hadesMinutes = 470;
  currentLiveGame = null;
  await app.gameSync.pollSteamLive(t0 + 70 * 60_000);
  const live2 = await app.inject({
    url: "/api/v1/now-playing",
    headers: { cookie },
  });
  assert.equal(live2.json().game, null);

  // 6. Play 45 minutes 3 hours later (> 60 min gap) -> starts a NEW separate session!
  hadesMinutes = 515;
  const delta3 = await app.gameSync.syncSteam({
    full: false,
    now: t0 + 250 * 60_000,
  });
  assert.equal(delta3.sessionsCreated, 1);
  assert.equal(delta3.sessionsCoalesced, 0);
  assert.equal(delta3.totalDeltaMinutes, 45);

  const diary = (
    await app.inject({ url: "/api/v1/diary?kind=game", headers: { cookie } })
  ).json();
  assert.equal(diary.totalCount, 2);

  const hadesItemId = diary.days[0].entries[0].itemId as string;
  const detail = (
    await app.inject({ url: `/api/v1/items/${hadesItemId}`, headers: { cookie } })
  ).json();
  assert.equal(detail.item.provider, "igdb");
  assert.equal(detail.item.title, "Hades II");
  assert.equal(detail.item.metadata.slug, "hades-ii");
  assert.equal(detail.item.metadata.url, "https://www.igdb.com/games/hades-ii");
  assert.equal(detail.item.metadata.steamAppId, "1145350");
  assert.equal(detail.item.externalUrl, "https://www.igdb.com/games/hades-ii");
  assert.match(lastExternalGamesQuery, /external_game_source = 1/);
  assert.match(lastIgdbGamesQuery, /\bslug\b/);
  assert.match(lastIgdbGamesQuery, /\burl\b/);
  assert.equal(detail.totals.logCount, 2);
  assert.equal(detail.totals.totalMinutes, 115); // 70 + 45
  assert.equal(detail.storeLifetime[0].playtimeMinutes, 515);

  // Status endpoint reports tracked games & steam config
  const status = await app.inject({
    url: "/api/sync/status",
    headers: { cookie },
  });
  assert.equal(status.statusCode, 200);
  assert.equal(status.json().steam.configured, true);
  assert.equal(status.json().steam.trackedGames, 2);
});

test("Epic Games OAuth connect, encrypted storage, token refresh, reconnect flagging, and playtime diffing", async (t) => {
  const dir = makeTempDir();
  let epicPlaytimeSec = 3600; // 60m baseline
  let refreshCalls = 0;
  let forceRefreshFailure = false;

  const mockFetch: FetchLike = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();

    if (url.includes("/account/api/oauth/token")) {
      const bodyStr = String(init?.body || "");
      if (bodyStr.includes("grant_type=authorization_code")) {
        return jsonResponse({
          account_id: "epic-acct-123",
          access_token: "epic-access-1",
          refresh_token: "epic-refresh-1",
          expires_in: 600,
        });
      }
      if (bodyStr.includes("grant_type=refresh_token")) {
        refreshCalls += 1;
        if (forceRefreshFailure) {
          return jsonResponse(
            { errorMessage: "Invalid refresh token" },
            400,
          );
        }
        return jsonResponse({
          account_id: "epic-acct-123",
          access_token: `epic-access-refreshed-${refreshCalls}`,
          refresh_token: `epic-refresh-${refreshCalls + 1}`,
          expires_in: 7200,
        });
      }
    }

    if (url.includes("/library/api/public/playtime/account/epic-acct-123/all")) {
      return jsonResponse([
        { artifactId: "art-alanwake2", totalTime: epicPlaytimeSec },
      ]);
    }

    if (url.includes("/library/api/public/items")) {
      return jsonResponse({
        records: [
          {
            artifactId: "art-alanwake2",
            appName: "AlanWake2",
            metadata: { title: "Alan Wake 2" },
          },
        ],
      });
    }

    return jsonResponse({ error: `Unexpected URL: ${url}` }, 404);
  };

  const app = await buildApp({
    databasePath: join(dir, "test.db"),
    adminPassword: TEST_PASSWORD,
    sessionSecret: TEST_SECRET,
    gameSync: { fetchImpl: mockFetch },
    enableArtworkLookup: false,
    serveStatic: false,
  });
  t.after(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const cookie = await loginAsAdmin(app);
  const t0 = Date.now();

  // 1. Connect via /api/epic/connect
  const connectRes = await app.inject({
    method: "POST",
    url: "/api/epic/connect",
    headers: { cookie },
    payload: { authorizationCode: "one-time-auth-code-xyz" },
  });
  assert.equal(connectRes.statusCode, 200);
  assert.equal(connectRes.json().epic.connected, true);
  assert.equal(connectRes.json().epic.accountId, "epic-acct-123");

  // Verify credentials are stored encrypted in app_settings (not plaintext!)
  const rawStored = app.scrobblDb.getSetting<Record<string, unknown>>("epic_auth");
  assert.ok(rawStored);
  assert.equal(rawStored.v, 1);
  assert.equal("accessToken" in rawStored, false);

  // 2. First sync establishes baseline (60 min), no logs
  const baseRun = await app.gameSync.syncEpic(t0);
  assert.equal(baseRun.baselineCount, 1);
  assert.equal(baseRun.sessionsCreated, 0);

  // 3. Advance clock past token expiry -> triggers automatic refresh_token flow and logs 50m delta
  epicPlaytimeSec = 6600; // 110 min (+50m)
  const deltaRun = await app.gameSync.syncEpic(t0 + 2 * 3600_000);
  assert.equal(refreshCalls, 1);
  assert.equal(deltaRun.sessionsCreated, 1);
  assert.equal(deltaRun.totalDeltaMinutes, 50);

  const diary = (
    await app.inject({ url: "/api/v1/diary?kind=game", headers: { cookie } })
  ).json();
  assert.equal(diary.totalCount, 1);
  assert.equal(diary.days[0].entries[0].item.title, "Alan Wake 2");
  assert.equal(diary.days[0].entries[0].source, "epic");

  // Verify Games library returns synced game with store lifetime playtime
  const libraryRes = await app.inject({
    url: "/api/v1/library/game",
    headers: { cookie },
  });
  assert.equal(libraryRes.statusCode, 200);
  const library = libraryRes.json();
  assert.equal(library.items.length, 1);
  assert.equal(library.items[0].item.title, "Alan Wake 2");
  assert.equal(library.items[0].totalMinutes, 50);
  assert.equal(library.items[0].storeLifetimeMinutes, 110);

  // 4. Simulate revoked refresh token -> flags needsReconnect without crashing
  forceRefreshFailure = true;
  await assert.rejects(
    () => app.gameSync.syncEpic(t0 + 10 * 3600_000),
    /Reconnect needed/,
  );
  const status = (
    await app.inject({ url: "/api/sync/status", headers: { cookie } })
  ).json();
  assert.equal(status.epic.connected, false);
  assert.equal(status.epic.needsReconnect, true);

  // 5. Disconnect cleans up settings
  const disconn = await app.inject({
    method: "DELETE",
    url: "/api/epic/connect",
    headers: { cookie },
  });
  assert.equal(disconn.statusCode, 200);
  assert.equal(disconn.json().epic.accountId, null);
});

test("POST /api/games/session accepts scrobble token only and logs game session", async (t) => {
  const dir = makeTempDir();
  const app = await buildApp({
    databasePath: join(dir, "test.db"),
    adminPassword: TEST_PASSWORD,
    sessionSecret: TEST_SECRET,
    enableArtworkLookup: false,
    serveStatic: false,
  });
  t.after(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const cookie = await loginAsAdmin(app);

  // Create read and scrobble tokens via /api/tokens
  const scrobbleTokRes = await app.inject({
    method: "POST",
    url: "/api/tokens",
    headers: { cookie },
    payload: { label: "Game Script", scope: "scrobble" },
  });
  assert.equal(scrobbleTokRes.statusCode, 201);
  const scrobbleRaw = scrobbleTokRes.json().rawToken as string;

  const readTokRes = await app.inject({
    method: "POST",
    url: "/api/tokens",
    headers: { cookie },
    payload: { label: "abhi.now", scope: "read" },
  });
  assert.equal(readTokRes.statusCode, 201);
  const readRaw = readTokRes.json().rawToken as string;

  // Read token rejected (403)
  const forbidden = await app.inject({
    method: "POST",
    url: "/api/games/session",
    headers: { authorization: `Bearer ${readRaw}` },
    payload: { title: "Minecraft", durationMinutes: 75 },
  });
  assert.equal(forbidden.statusCode, 403);

  // Scrobble token accepted (201)
  const ok = await app.inject({
    method: "POST",
    url: "/api/games/session",
    headers: { authorization: `Token ${scrobbleRaw}` },
    payload: {
      title: "Minecraft",
      durationMinutes: 75,
      loggedDate: "2026-12-18",
      tags: ["endless"],
      metadata: { url: "https://www.minecraft.net/" },
    },
  });
  assert.equal(ok.statusCode, 201);
  const body = ok.json();
  assert.equal(body.source, "webhook");
  assert.equal(body.durationMinutes, 75);
  assert.equal(body.item.title, "Minecraft");
  assert.equal(body.item.metadata.url, "https://www.minecraft.net/");
  assert.equal(body.item.externalUrl, "https://www.minecraft.net/");
});
