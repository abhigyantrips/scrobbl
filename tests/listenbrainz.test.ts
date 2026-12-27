import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildApp } from "../src/server/app.js";
import type { FetchLike } from "../src/server/providers/index.js";

const TEST_PASSWORD = "test-admin-password-123";
const TEST_SECRET = "0123456789abcdef0123456789abcdef";

function makeTempDir(prefix = "scrobbl-lbz-") {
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

test("ListenBrainz validate-token, playing_now, single, import, ±120s dedupe, async artwork cache, and /api/v1/music analytics", async (t) => {
  const dir = makeTempDir();
  let caaCalls = 0;
  let deezerCalls = 0;

  const mockFetch: FetchLike = async (input) => {
    const url = typeof input === "string" ? input : input.toString();

    if (url.startsWith("https://coverartarchive.org/release/mbid-in-rainbows")) {
      caaCalls += 1;
      return new Response(null, { status: 200 });
    }

    if (url.startsWith("https://api.deezer.com/search/album")) {
      deezerCalls += 1;
      if (url.includes("Random+Access+Memories") || url.includes("Daft")) {
        return jsonResponse({
          data: [
            {
              title: "Random Access Memories",
              cover_big: "https://e-cdns-images.dzcdn.net/images/cover/ram-big.jpg",
            },
          ],
        });
      }
      return jsonResponse({ data: [] });
    }

    return new Response(null, { status: 404 });
  };

  const app = await buildApp({
    databasePath: join(dir, "test.db"),
    adminPassword: TEST_PASSWORD,
    sessionSecret: TEST_SECRET,
    timezone: "Asia/Kolkata",
    providers: {
      apiContact: "test@abhi.now",
      fetchImpl: mockFetch,
    },
    serveStatic: false,
  });
  t.after(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const cookie = await loginAsAdmin(app);

  // Set profile username for validate-token response
  await app.inject({
    method: "PATCH",
    url: "/api/settings",
    headers: { cookie },
    payload: { username: "abhi" },
  });

  // Create scrobble & read tokens via /api/tokens
  const scrobbleTokenRes = await app.inject({
    method: "POST",
    url: "/api/tokens",
    headers: { cookie },
    payload: { label: "Pano Scrobbler", scope: "scrobble" },
  });
  assert.equal(scrobbleTokenRes.statusCode, 201);
  const { token: scrobbleMeta, rawToken: scrobbleRaw } =
    scrobbleTokenRes.json();

  const readTokenRes = await app.inject({
    method: "POST",
    url: "/api/tokens",
    headers: { cookie },
    payload: { label: "abhi.now", scope: "read" },
  });
  const { rawToken: readRaw } = readTokenRes.json();

  // List tokens never exposes hashes or raw tokens
  const listed = (
    await app.inject({ url: "/api/tokens", headers: { cookie } })
  ).json();
  assert.equal(listed.tokens.length, 2);
  assert.equal("tokenHash" in listed.tokens[0], false);
  assert.equal("rawToken" in listed.tokens[0], false);

  // 1. validate-token accepts scrobble Token & Bearer on both /apis/listenbrainz/1 and /1
  const validToken = await app.inject({
    url: "/apis/listenbrainz/1/validate-token",
    headers: { authorization: `Token ${scrobbleRaw}` },
  });
  assert.equal(validToken.statusCode, 200);
  assert.deepEqual(validToken.json(), {
    code: 200,
    message: "Token valid.",
    valid: true,
    user_name: "abhi",
  });

  const rootAliasValid = await app.inject({
    url: "/1/validate-token",
    headers: { authorization: `Token ${scrobbleRaw}` },
  });
  assert.equal(rootAliasValid.statusCode, 200);
  assert.equal(rootAliasValid.json().valid, true);

  const infoProbe = await app.inject("/apis/listenbrainz/1");
  assert.equal(infoProbe.statusCode, 200);
  assert.equal(infoProbe.json().status, "ok");

  const readRejected = await app.inject({
    url: "/apis/listenbrainz/1/validate-token",
    headers: { authorization: `Token ${readRaw}` },
  });
  assert.equal(readRejected.statusCode, 403);
  assert.equal(readRejected.json().valid, false);

  const invalidRejected = await app.inject({
    url: "/apis/listenbrainz/1/validate-token",
    headers: { authorization: "Token totally-invalid" },
  });
  assert.equal(invalidRejected.statusCode, 401);
  assert.equal(invalidRejected.json().valid, false);

  // 2. playing_now sets live track & triggers async Deezer art lookup
  const playingNowRes = await app.inject({
    method: "POST",
    url: "/apis/listenbrainz/1/submit-listens",
    headers: { authorization: `Token ${scrobbleRaw}` },
    payload: {
      listen_type: "playing_now",
      payload: [
        {
          track_metadata: {
            artist_name: "Daft Punk",
            track_name: "Instant Crush",
            release_name: "Random Access Memories",
            additional_info: { duration_ms: 337_000 },
          },
        },
      ],
    },
  });
  assert.equal(playingNowRes.statusCode, 200);
  assert.deepEqual(playingNowRes.json(), { status: "ok" });

  await app.artwork.whenIdle();

  const np = (
    await app.inject({
      url: "/api/v1/now-playing",
      headers: { authorization: `Bearer ${readRaw}` },
    })
  ).json();
  assert.equal(np.music.trackName, "Instant Crush");
  assert.equal(
    np.music.artUrl,
    "https://e-cdns-images.dzcdn.net/images/cover/ram-big.jpg",
  );
  assert.equal(deezerCalls, 1);

  // 3. single scrobble inserts listen, clears matching playing_now, and rejects ±120s duplicates silently
  const ts1 = Math.floor(Date.now() / 1000) - 60;
  const single1 = await app.inject({
    method: "POST",
    url: "/apis/listenbrainz/1/submit-listens",
    headers: { authorization: `Token ${scrobbleRaw}` },
    payload: {
      listen_type: "single",
      payload: [
        {
          listened_at: ts1,
          track_metadata: {
            artist_name: "Daft Punk",
            track_name: "Instant Crush",
            release_name: "Random Access Memories",
            additional_info: { duration_ms: 337_000 },
          },
        },
      ],
    },
  });
  assert.equal(single1.statusCode, 200);

  // Now playing cleared because finished track matches
  const npAfter = (
    await app.inject({
      url: "/api/v1/now-playing",
      headers: { authorization: `Bearer ${readRaw}` },
    })
  ).json();
  assert.equal(npAfter.music, null);

  // Retry 45s later (within ±120s) -> returns ok without duplicating
  const duplicateRetry = await app.inject({
    method: "POST",
    url: "/apis/listenbrainz/1/submit-listens",
    headers: { authorization: `Token ${scrobbleRaw}` },
    payload: {
      listen_type: "single",
      payload: [
        {
          listened_at: ts1 + 45,
          track_metadata: {
            artist_name: "daft punk",
            track_name: "INSTANT CRUSH",
            release_name: "Random Access Memories",
          },
        },
      ],
    },
  });
  assert.equal(duplicateRetry.statusCode, 200);

  // 4. import batch inserts multiple listens + Cover Art Archive lookup via release_mbid
  const importRes = await app.inject({
    method: "POST",
    url: "/apis/listenbrainz/1/submit-listens",
    headers: { authorization: `Token ${scrobbleRaw}` },
    payload: {
      listen_type: "import",
      payload: [
        {
          listened_at: ts1 - 600,
          track_metadata: {
            artist_name: "Radiohead",
            track_name: "Weird Fishes/Arpeggi",
            release_name: "In Rainbows",
            additional_info: {
              duration_ms: 318_000,
              release_mbid: "mbid-in-rainbows",
              recording_mbid: "rec-weird-fishes",
              artist_mbids: ["art-radiohead"],
            },
          },
        },
        {
          listened_at: ts1 - 580, // duplicate within ±120s in same batch!
          track_metadata: {
            artist_name: "Radiohead",
            track_name: "Weird Fishes/Arpeggi",
            release_name: "In Rainbows",
          },
        },
        {
          listened_at: ts1 - 1200,
          track_metadata: {
            artist_name: "Radiohead",
            track_name: "Reckoner",
            release_name: "In Rainbows",
            additional_info: {
              duration_ms: 290_000,
              release_mbid: "mbid-in-rainbows",
            },
          },
        },
      ],
    },
  });
  assert.equal(importRes.statusCode, 200);
  await app.artwork.whenIdle();
  assert.equal(caaCalls, 1);

  // 5. GET /apis/listenbrainz/1/user/:username/listens works with read/scrobble/cookie
  const lbzListens = await app.inject({
    url: "/apis/listenbrainz/1/user/abhi/listens?count=10",
    headers: { authorization: `Token ${readRaw}` },
  });
  assert.equal(lbzListens.statusCode, 200);
  const lbzBody = lbzListens.json();
  assert.equal(lbzBody.payload.count, 3);
  assert.equal(lbzBody.payload.user_id, "abhi");
  assert.equal(
    lbzBody.payload.listens[0].track_metadata.track_name,
    "Instant Crush",
  );

  // 6. GET /api/v1/music analytics with ETag + pagination
  const musicPage1 = await app.inject({
    url: "/api/v1/music?range=all&limit=2",
    headers: { authorization: `Bearer ${readRaw}` },
  });
  assert.equal(musicPage1.statusCode, 200);
  const m1 = musicPage1.json();
  assert.equal(m1.totalListens, 3);
  assert.equal(m1.topArtists[0].name, "Radiohead");
  assert.equal(m1.topArtists[0].plays, 2);
  assert.equal(m1.topAlbums[0].name, "In Rainbows");
  assert.match(m1.topAlbums[0].artUrl, /coverartarchive\.org/);
  assert.equal(m1.recentListens.length, 2);
  assert.ok(m1.nextCursor);

  const musicPage2 = await app.inject({
    url: `/api/v1/music?range=all&limit=2&cursor=${encodeURIComponent(m1.nextCursor)}`,
    headers: { authorization: `Bearer ${readRaw}` },
  });
  assert.equal(musicPage2.statusCode, 200);
  assert.equal(musicPage2.json().recentListens.length, 1);
  assert.equal(musicPage2.json().nextCursor, null);

  // 6b. Filtering recentListens by artist, album, track, and free-text query
  const byArtist = (
    await app.inject({
      url: "/api/v1/music?range=all&artist=Radiohead",
      headers: { authorization: `Bearer ${readRaw}` },
    })
  ).json();
  assert.equal(byArtist.recentListens.length, 2);
  assert.ok(
    byArtist.recentListens.every(
      (l: { artistName: string }) => l.artistName === "Radiohead",
    ),
  );
  // Window-level totals remain unfiltered so summary & top lists stay intact
  assert.equal(byArtist.totalListens, 3);

  const byAlbum = (
    await app.inject({
      url: "/api/v1/music?range=all&album=Random%20Access%20Memories",
      headers: { authorization: `Bearer ${readRaw}` },
    })
  ).json();
  assert.equal(byAlbum.recentListens.length, 1);
  assert.equal(byAlbum.recentListens[0].trackName, "Instant Crush");

  const byTrack = (
    await app.inject({
      url: "/api/v1/music?range=all&track=Reckoner",
      headers: { authorization: `Bearer ${readRaw}` },
    })
  ).json();
  assert.equal(byTrack.recentListens.length, 1);
  assert.equal(byTrack.recentListens[0].trackName, "Reckoner");

  const byQuery = (
    await app.inject({
      url: "/api/v1/music?range=all&q=fishes",
      headers: { authorization: `Bearer ${readRaw}` },
    })
  ).json();
  assert.equal(byQuery.recentListens.length, 1);
  assert.equal(byQuery.recentListens[0].trackName, "Weird Fishes/Arpeggi");

  // 7. Revoking scrobble token immediately blocks validate-token & submit-listens
  const revoke = await app.inject({
    method: "DELETE",
    url: `/api/tokens/${scrobbleMeta.id}`,
    headers: { cookie },
  });
  assert.equal(revoke.statusCode, 200);

  const afterRevoke = await app.inject({
    url: "/apis/listenbrainz/1/validate-token",
    headers: { authorization: `Token ${scrobbleRaw}` },
  });
  assert.equal(afterRevoke.statusCode, 401);
});

test("Artwork resolver uses iTunes Search API, rejects wrong albums, skips caching transient errors, backfills on /api/v1/music, and resolves cached playing_now by artist::album", async (t) => {
  const dir = makeTempDir("scrobbl-art-");
  let itunesCalls = 0;
  let transientAttempts = 0;

  const mockFetch: FetchLike = async (input) => {
    const url = typeof input === "string" ? input : input.toString();

    if (url.startsWith("https://itunes.apple.com/search")) {
      itunesCalls += 1;
      const parsed = new URL(url);
      const term = (parsed.searchParams.get("term") ?? "").toLowerCase();

      if (term.includes("peach pit")) {
        return jsonResponse({
          resultCount: 2,
          results: [
            {
              artistName: "Peach Pit",
              collectionName: "Peach Pit (Audiotree Live) - EP",
              artworkUrl100:
                "https://is1-ssl.mzstatic.com/image/thumb/wrong/100x100bb.jpg",
            },
            {
              artistName: "Peach Pit",
              collectionName: "Being So Normal",
              artworkUrl100:
                "https://is1-ssl.mzstatic.com/image/thumb/being-so-normal/100x100bb.jpg",
            },
          ],
        });
      }

      if (term.includes("transient band")) {
        transientAttempts += 1;
        return new Response("Rate limited", { status: 429 });
      }

      if (term.includes("tame impala")) {
        return jsonResponse({
          resultCount: 1,
          results: [
            {
              artistName: "Tame Impala",
              collectionName: "Currents (Deluxe Edition)",
              artworkUrl100:
                "https://is1-ssl.mzstatic.com/image/thumb/currents/100x100bb.jpg",
            },
          ],
        });
      }

      return jsonResponse({ resultCount: 0, results: [] });
    }

    if (url.startsWith("https://api.deezer.com/search/album")) {
      // Simulate geo-blocked Deezer returning HTTP 200 with empty data
      return jsonResponse({ data: [], total: 0 });
    }

    return new Response(null, { status: 404 });
  };

  const dbPath = join(dir, "test.db");
  const app = await buildApp({
    databasePath: dbPath,
    adminPassword: TEST_PASSWORD,
    sessionSecret: TEST_SECRET,
    timezone: "Asia/Kolkata",
    providers: {
      apiContact: "test@abhi.now",
      fetchImpl: mockFetch,
    },
    serveStatic: false,
  });
  t.after(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const cookie = await loginAsAdmin(app);
  const scrobbleTokenRes = await app.inject({
    method: "POST",
    url: "/api/tokens",
    headers: { cookie },
    payload: { label: "Test Scrobbler", scope: "scrobble" },
  });
  const { rawToken: scrobbleRaw } = scrobbleTokenRes.json();

  // 1. iTunes resolves matching album (ignoring unrelated Audiotree Live EP) and upgrades to 600x600
  const art = await app.artwork.resolveArtwork({
    artistName: "Peach Pit",
    albumName: "Being So Normal",
  });
  assert.equal(
    art,
    "https://is1-ssl.mzstatic.com/image/thumb/being-so-normal/600x600bb.jpg",
  );
  assert.equal(itunesCalls, 1);

  // 2. playing_now without release_mbid immediately picks up cached artist::album art
  const playingNowRes = await app.inject({
    method: "POST",
    url: "/apis/listenbrainz/1/submit-listens",
    headers: { authorization: `Token ${scrobbleRaw}` },
    payload: {
      listen_type: "playing_now",
      payload: [
        {
          track_metadata: {
            artist_name: "Peach Pit",
            track_name: "Shampoo Bottles",
            release_name: "Being So Normal",
          },
        },
      ],
    },
  });
  assert.equal(playingNowRes.statusCode, 200);
  const np = (
    await app.inject({ url: "/api/v1/now-playing", headers: { cookie } })
  ).json();
  assert.equal(
    np.music.artUrl,
    "https://is1-ssl.mzstatic.com/image/thumb/being-so-normal/600x600bb.jpg",
  );

  // 3. Lazy read-time backfill populates art for pre-existing uncached listens on GET /api/v1/music
  app.scrobblDb.insertMusicListenIfUnique(
    {
      listenedAt: Date.now() - 120_000,
      listenedDate: "2026-12-27",
      trackName: "Let It Happen",
      artistName: "Tame Impala",
      albumName: "Currents",
      durationMs: 245_000,
      recordingMbid: null,
      releaseMbid: null,
      artistMbid: null,
      source: "spotify_import",
    },
    120_000,
    Date.now(),
  );

  const beforeBackfill = (
    await app.inject({ url: "/api/v1/music?range=all", headers: { cookie } })
  ).json();
  assert.equal(beforeBackfill.recentListens[0].artUrl, null);

  // Wait for background backfill triggered by GET /api/v1/music
  await app.artwork.whenIdle();

  const afterBackfill = (
    await app.inject({ url: "/api/v1/music?range=all", headers: { cookie } })
  ).json();
  assert.equal(
    afterBackfill.recentListens[0].artUrl,
    "https://is1-ssl.mzstatic.com/image/thumb/currents/600x600bb.jpg",
  );
  assert.equal(
    afterBackfill.topAlbums[0].artUrl,
    "https://is1-ssl.mzstatic.com/image/thumb/currents/600x600bb.jpg",
  );

  // 4. Transient HTTP 429 is NOT persisted as a permanent "miss" in artwork_cache
  const transientResult = await app.artwork.resolveArtwork({
    artistName: "Transient Band",
    albumName: "Rate Limited LP",
  });
  assert.equal(transientResult, null);
  assert.equal(transientAttempts, 1);
  assert.equal(
    app.scrobblDb.getArtworkCache("transient band::rate limited lp"),
    undefined,
  );
});

test("Artwork resolver clears legacy stale miss cache once on version upgrade while keeping found entries", async (t) => {
  const dir = makeTempDir("scrobbl-art-reset-");
  const dbPath = join(dir, "test.db");

  const app1 = await buildApp({
    databasePath: dbPath,
    adminPassword: TEST_PASSWORD,
    sessionSecret: TEST_SECRET,
    enableArtworkLookup: false,
    serveStatic: false,
  });

  // Simulate legacy DB before artwork_resolver_version = 2
  app1.scrobblDb.deleteSetting("artwork_resolver_version");
  app1.scrobblDb.setArtworkCache({
    cacheKey: "peach pit::being so normal",
    artUrl: null,
    status: "miss",
    fetchedAt: Date.now(),
  });
  app1.scrobblDb.setArtworkCache({
    cacheKey: "radiohead::in rainbows",
    artUrl: "https://coverartarchive.org/release/mbid/front-250",
    status: "found",
    fetchedAt: Date.now(),
  });
  await app1.close();

  const app2 = await buildApp({
    databasePath: dbPath,
    adminPassword: TEST_PASSWORD,
    sessionSecret: TEST_SECRET,
    enableArtworkLookup: false,
    serveStatic: false,
  });
  t.after(async () => {
    await app2.close();
    rmSync(dir, { recursive: true, force: true });
  });

  assert.equal(
    app2.scrobblDb.getArtworkCache("peach pit::being so normal"),
    undefined,
  );
  assert.equal(
    app2.scrobblDb.getArtworkCache("radiohead::in rainbows")?.status,
    "found",
  );
});
