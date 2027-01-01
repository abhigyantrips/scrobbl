import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildApp } from "../src/server/app.js";
import { generateApiToken } from "../src/server/security/auth.js";
import type { FetchLike } from "../src/server/providers/index.js";
import type {
  DiaryResponse,
  IgnoredItemsResponse,
  ItemDetailResponse,
  NowPlayingResponse,
  OverviewResponse,
} from "../src/shared/types.js";

const TEST_PASSWORD = "test-admin-password-123";
const TEST_SECRET = "0123456789abcdef0123456789abcdef";

function makeTempDir(prefix = "scrobbl-ignored-") {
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

test("ignored media items: hidden from public API, controllable in admin views, still logged, and restorable", async (t) => {
  const dir = makeTempDir();
  const app = await buildApp({
    databasePath: join(dir, "test.db"),
    adminPassword: TEST_PASSWORD,
    sessionSecret: TEST_SECRET,
    serveStatic: false,
  });
  t.after(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const cookie = await loginAsAdmin(app);
  const readToken = generateApiToken("read");
  app.scrobblDb.createApiTokenRecord({
    label: "Public read token",
    scope: "read",
    tokenHash: readToken.hash,
    tokenPrefix: readToken.prefix,
  });
  const scrobbleToken = generateApiToken("scrobble");
  app.scrobblDb.createApiTokenRecord({
    label: "Game webhook",
    scope: "scrobble",
    tokenHash: scrobbleToken.hash,
    tokenPrefix: scrobbleToken.prefix,
  });

  // Create one visible game and one game we will ignore
  const visibleLogRes = await app.inject({
    method: "POST",
    url: "/api/logs",
    headers: { cookie },
    payload: {
      item: {
        kind: "game",
        provider: "manual",
        externalId: "visible-game",
        title: "Hades II",
      },
      durationMinutes: 90,
      tags: ["roguelike"],
    },
  });
  assert.equal(visibleLogRes.statusCode, 201);
  const visibleItemId = visibleLogRes.json().itemId as string;

  const ignoredLogRes = await app.inject({
    method: "POST",
    url: "/api/logs",
    headers: { cookie },
    payload: {
      item: {
        kind: "game",
        provider: "manual",
        externalId: "wallpaper-engine",
        title: "Wallpaper Engine",
      },
      durationMinutes: 120,
      tags: ["utility-secret"],
    },
  });
  assert.equal(ignoredLogRes.statusCode, 201);
  const ignoredItemId = ignoredLogRes.json().itemId as string;

  // Set Wallpaper Engine as live now-playing game
  app.scrobblDb.setGameNowPlaying({
    platform: "steam",
    externalGameId: "431960",
    itemId: ignoredItemId,
    gameName: "Wallpaper Engine",
    posterUrl: null,
    startedAt: Date.now() - 60_000,
    updatedAt: Date.now(),
    active: true,
  });

  // Ignore Wallpaper Engine via PATCH /api/items/:id
  const patchRes = await app.inject({
    method: "PATCH",
    url: `/api/items/${ignoredItemId}`,
    headers: { cookie },
    payload: { ignored: true },
  });
  assert.equal(patchRes.statusCode, 200);
  assert.equal(patchRes.json().ignored, true);

  // Metadata resetAll must not clear ignored flag
  const resetRes = await app.inject({
    method: "PATCH",
    url: `/api/items/${ignoredItemId}`,
    headers: { cookie },
    payload: { resetAll: true },
  });
  assert.equal(resetRes.statusCode, 200);
  assert.equal(resetRes.json().ignored, true);

  // Subsequent webhook session is still logged normally on the ignored item
  const webhookRes = await app.inject({
    method: "POST",
    url: "/api/games/session",
    headers: { authorization: `Bearer ${scrobbleToken.raw}` },
    payload: {
      title: "Wallpaper Engine",
      provider: "manual",
      externalId: "wallpaper-engine",
      durationMinutes: 30,
    },
  });
  assert.equal(webhookRes.statusCode, 201);
  assert.equal(webhookRes.json().item.ignored, true);

  // 1. Public Read Token API must NEVER see Wallpaper Engine anywhere
  const tokenHeaders = { authorization: `Bearer ${readToken.raw}` };

  const tokenNowPlaying = (
    await app.inject({
      method: "GET",
      url: "/api/v1/now-playing",
      headers: tokenHeaders,
    })
  ).json() as NowPlayingResponse;
  assert.equal(tokenNowPlaying.game, null);

  const tokenOverview = (
    await app.inject({
      method: "GET",
      url: "/api/v1/overview?range=all",
      headers: tokenHeaders,
    })
  ).json() as OverviewResponse;
  assert.equal(tokenOverview.gameNowPlaying, null);
  assert.equal(tokenOverview.kpis.games.totalMinutes, 90);
  assert.equal(tokenOverview.kpis.games.sessions, 1);
  assert.deepEqual(
    tokenOverview.topGames.map((g) => g.item.id),
    [visibleItemId],
  );
  assert.deepEqual(
    tokenOverview.recentLogs.map((l) => l.itemId),
    [visibleItemId],
  );

  const tokenDiary = (
    await app.inject({
      method: "GET",
      url: "/api/v1/diary",
      headers: tokenHeaders,
    })
  ).json() as DiaryResponse;
  assert.equal(tokenDiary.totalCount, 1);
  assert.deepEqual(tokenDiary.availableTags, ["roguelike"]);
  assert.equal(tokenDiary.days[0]?.entries[0]?.itemId, visibleItemId);

  const tokenItemDetail = await app.inject({
    method: "GET",
    url: `/api/v1/items/${ignoredItemId}`,
    headers: tokenHeaders,
  });
  assert.equal(tokenItemDetail.statusCode, 404);

  const tokenFeedJson = (
    await app.inject({
      method: "GET",
      url: "/api/v1/feed.json",
      headers: tokenHeaders,
    })
  ).json() as { items: Array<{ title: string }> };
  assert.equal(tokenFeedJson.items.length, 1);
  assert.ok(tokenFeedJson.items[0].title.includes("Hades II"));

  const tokenFeedXml = (
    await app.inject({
      method: "GET",
      url: "/api/v1/feed.xml",
      headers: tokenHeaders,
    })
  ).body;
  assert.ok(tokenFeedXml.includes("Hades II"));
  assert.ok(!tokenFeedXml.includes("Wallpaper Engine"));

  // 2. Admin UI with hideIgnoredItems = false (default) STILL sees ignored items
  const settingsRes = (
    await app.inject({
      method: "GET",
      url: "/api/settings",
      headers: { cookie },
    })
  ).json() as { profile: { hideIgnoredItems: boolean }; ignoredCount: number };
  assert.equal(settingsRes.profile.hideIgnoredItems, false);
  assert.equal(settingsRes.ignoredCount, 1);

  const adminOverviewVisible = (
    await app.inject({
      method: "GET",
      url: "/api/v1/overview?range=all",
      headers: { cookie },
    })
  ).json() as OverviewResponse;
  assert.equal(adminOverviewVisible.gameNowPlaying?.gameName, "Wallpaper Engine");
  assert.equal(adminOverviewVisible.kpis.games.totalMinutes, 240); // 90 + 120 + 30
  assert.equal(adminOverviewVisible.kpis.games.sessions, 3);

  const adminDiaryVisible = (
    await app.inject({
      method: "GET",
      url: "/api/v1/diary",
      headers: { cookie },
    })
  ).json() as DiaryResponse;
  assert.equal(adminDiaryVisible.totalCount, 3);
  assert.ok(adminDiaryVisible.availableTags.includes("utility-secret"));
  const ignoredDiaryEntry = adminDiaryVisible.days
    .flatMap((d) => d.entries)
    .find((e) => e.itemId === ignoredItemId);
  assert.equal(ignoredDiaryEntry?.item.ignored, true);

  // 3. Turn ON hideIgnoredItems -> hidden across ALL admin views, while item detail remains accessible
  const enableHideRes = await app.inject({
    method: "PATCH",
    url: "/api/settings",
    headers: { cookie },
    payload: { hideIgnoredItems: true },
  });
  assert.equal(enableHideRes.statusCode, 200);
  assert.equal(enableHideRes.json().profile.hideIgnoredItems, true);

  const adminNowPlayingHidden = (
    await app.inject({
      method: "GET",
      url: "/api/v1/now-playing",
      headers: { cookie },
    })
  ).json() as NowPlayingResponse;
  assert.equal(adminNowPlayingHidden.game, null);

  const adminOverviewHidden = (
    await app.inject({
      method: "GET",
      url: "/api/v1/overview?range=all",
      headers: { cookie },
    })
  ).json() as OverviewResponse;
  assert.equal(adminOverviewHidden.gameNowPlaying, null);
  assert.equal(adminOverviewHidden.kpis.games.totalMinutes, 90);
  assert.equal(adminOverviewHidden.kpis.games.sessions, 1);
  assert.deepEqual(
    adminOverviewHidden.topGames.map((g) => g.item.id),
    [visibleItemId],
  );

  const adminDiaryHidden = (
    await app.inject({
      method: "GET",
      url: "/api/v1/diary",
      headers: { cookie },
    })
  ).json() as DiaryResponse;
  assert.equal(adminDiaryHidden.totalCount, 1);
  assert.deepEqual(adminDiaryHidden.availableTags, ["roguelike"]);

  // Admin can still open ignored item detail directly (e.g. from Manage Ignored Items)
  const adminItemDetailRes = await app.inject({
    method: "GET",
    url: `/api/v1/items/${ignoredItemId}`,
    headers: { cookie },
  });
  assert.equal(adminItemDetailRes.statusCode, 200);
  const adminItemDetail = adminItemDetailRes.json() as ItemDetailResponse;
  assert.equal(adminItemDetail.item.ignored, true);
  assert.equal(adminItemDetail.totals.logCount, 2);
  assert.equal(adminItemDetail.totals.totalMinutes, 150);

  // 4. Un-ignore via DELETE /api/ignored-items/:id -> visible everywhere again
  const unignoreRes = await app.inject({
    method: "DELETE",
    url: `/api/ignored-items/${ignoredItemId}`,
    headers: { cookie },
  });
  assert.equal(unignoreRes.statusCode, 200);
  assert.equal(unignoreRes.json().item.ignored, false);

  const tokenItemAfterRestore = await app.inject({
    method: "GET",
    url: `/api/v1/items/${ignoredItemId}`,
    headers: tokenHeaders,
  });
  assert.equal(tokenItemAfterRestore.statusCode, 200);

  const tokenOverviewAfterRestore = (
    await app.inject({
      method: "GET",
      url: "/api/v1/overview?range=all",
      headers: tokenHeaders,
    })
  ).json() as OverviewResponse;
  assert.equal(tokenOverviewAfterRestore.kpis.games.totalMinutes, 240);
});

test("pre-ignoring a Steam game before auto-sync logs sessions privately and hides live presence", async (t) => {
  const dir = makeTempDir();
  let steamPlaytimeMinutes = 100;
  let playingLive = false;

  const mockFetch: FetchLike = async (input) => {
    const url = typeof input === "string" ? input : input.toString();
    if (url.includes("GetOwnedGames")) {
      return jsonResponse({
        response: {
          games: [
            {
              appid: 431960,
              name: "Wallpaper Engine",
              playtime_forever: steamPlaytimeMinutes,
              rtime_last_played: Math.floor(Date.now() / 1000),
            },
          ],
        },
      });
    }
    if (url.includes("GetRecentlyPlayedGames")) {
      return jsonResponse({
        response: {
          games: [
            {
              appid: 431960,
              name: "Wallpaper Engine",
              playtime_forever: steamPlaytimeMinutes,
              rtime_last_played: Math.floor(Date.now() / 1000),
            },
          ],
        },
      });
    }
    if (url.includes("GetPlayerSummaries")) {
      return jsonResponse({
        response: {
          players: [
            playingLive
              ? {
                  steamid: "76561198000000001",
                  gameid: "431960",
                  gameextrainfo: "Wallpaper Engine",
                }
              : { steamid: "76561198000000001" },
          ],
        },
      });
    }
    return jsonResponse({ error: `Unexpected URL: ${url}` }, 404);
  };

  const app = await buildApp({
    databasePath: join(dir, "test.db"),
    adminPassword: TEST_PASSWORD,
    sessionSecret: TEST_SECRET,
    gameSync: {
      steamApiKey: "fake-key",
      steamId: "76561198000000001",
      enableScheduler: false,
      fetchImpl: mockFetch,
    },
    serveStatic: false,
  });
  t.after(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const cookie = await loginAsAdmin(app);
  const readToken = generateApiToken("read");
  app.scrobblDb.createApiTokenRecord({
    label: "Public read",
    scope: "read",
    tokenHash: readToken.hash,
    tokenPrefix: readToken.prefix,
  });

  // Initial Steam sync baselines Wallpaper Engine without creating logs or media_items
  const baselineRes = await app.inject({
    method: "POST",
    url: "/api/sync/steam",
    headers: { cookie },
  });
  assert.equal(baselineRes.statusCode, 200);
  assert.equal(baselineRes.json().result.baselineCount, 1);
  assert.equal(baselineRes.json().result.sessionsCreated, 0);

  // GET /api/ignored-items surfaces the baselined Steam game in trackedGames
  const listBefore = (
    await app.inject({
      method: "GET",
      url: "/api/ignored-items",
      headers: { cookie },
    })
  ).json() as IgnoredItemsResponse;
  assert.equal(listBefore.items.length, 0);
  assert.equal(listBefore.trackedGames.length, 1);
  assert.equal(listBefore.trackedGames[0].externalGameId, "431960");
  assert.equal(listBefore.trackedGames[0].itemId, null);

  // Pre-ignore Wallpaper Engine from trackedGames before any session is logged
  const preIgnoreRes = await app.inject({
    method: "POST",
    url: "/api/ignored-items",
    headers: { cookie },
    payload: {
      gameSync: {
        platform: "steam",
        externalGameId: "431960",
      },
    },
  });
  assert.equal(preIgnoreRes.statusCode, 201);
  const preIgnoredId = preIgnoreRes.json().item.id as string;
  assert.equal(preIgnoreRes.json().item.ignored, true);

  // Also pre-ignore a manual media item directly
  const manualIgnoreRes = await app.inject({
    method: "POST",
    url: "/api/ignored-items",
    headers: { cookie },
    payload: {
      item: {
        kind: "movie",
        provider: "manual",
        title: "Guilty Pleasure Movie",
      },
    },
  });
  assert.equal(manualIgnoreRes.statusCode, 201);
  assert.equal(manualIgnoreRes.json().item.ignored, true);

  // Simulate Steam playtime delta (+45m) and live presence
  steamPlaytimeMinutes = 145;
  playingLive = true;

  const syncDeltaRes = await app.inject({
    method: "POST",
    url: "/api/sync/steam",
    headers: { cookie },
  });
  assert.equal(syncDeltaRes.statusCode, 200);
  assert.equal(syncDeltaRes.json().result.sessionsCreated, 1);
  assert.equal(syncDeltaRes.json().result.totalDeltaMinutes, 45);

  // Verify the session WAS logged to the pre-ignored item
  const itemDetail = (
    await app.inject({
      method: "GET",
      url: `/api/v1/items/${preIgnoredId}`,
      headers: { cookie },
    })
  ).json() as ItemDetailResponse;
  assert.equal(itemDetail.item.ignored, true);
  assert.equal(itemDetail.totals.logCount, 1);
  assert.equal(itemDetail.totals.totalMinutes, 45);

  // Verify public Read API hides both the logged session and live Now Playing
  const tokenHeaders = { authorization: `Bearer ${readToken.raw}` };
  const tokenNowPlaying = (
    await app.inject({
      method: "GET",
      url: "/api/v1/now-playing",
      headers: tokenHeaders,
    })
  ).json() as NowPlayingResponse;
  assert.equal(tokenNowPlaying.game, null);

  const tokenDiary = (
    await app.inject({
      method: "GET",
      url: "/api/v1/diary",
      headers: tokenHeaders,
    })
  ).json() as DiaryResponse;
  assert.equal(tokenDiary.totalCount, 0);

  // Verify Manage Ignored Items reflects the new logCount and removed it from trackedGames
  const listAfter = (
    await app.inject({
      method: "GET",
      url: "/api/ignored-items",
      headers: { cookie },
    })
  ).json() as IgnoredItemsResponse;
  assert.equal(listAfter.trackedGames.length, 0);
  const wallpaperSummary = listAfter.items.find(
    (entry) => entry.item.id === preIgnoredId,
  );
  assert.equal(wallpaperSummary?.logCount, 1);
});
