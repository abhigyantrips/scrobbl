import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildApp } from "../src/server/app.js";

const TEST_PASSWORD = "test-admin-password-123";
const TEST_SECRET = "0123456789abcdef0123456789abcdef";

function makeTempDir(prefix = "scrobbl-import-") {
  return mkdtempSync(join(tmpdir(), prefix));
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

test("Spotify Extended Streaming History importer filters skips/podcasts and deduplicates across re-imports", async (t) => {
  const dir = makeTempDir();
  const app = await buildApp({
    databasePath: join(dir, "test.db"),
    adminPassword: TEST_PASSWORD,
    sessionSecret: TEST_SECRET,
    timezone: "Asia/Kolkata",
    enableArtworkLookup: false,
    serveStatic: false,
  });
  t.after(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const cookie = await loginAsAdmin(app);

  const fixtureFile1 = [
    {
      ts: "2026-12-10T18:30:00Z", // 2026-12-11 00:00:00 IST!
      ms_played: 245_000,
      master_metadata_track_name: "Let It Happen",
      master_metadata_album_artist_name: "Tame Impala",
      master_metadata_album_album_name: "Currents",
    },
    {
      ts: "2026-12-10T18:35:00Z",
      ms_played: 12_500, // short skip (< 30s)
      master_metadata_track_name: "Nangs",
      master_metadata_album_artist_name: "Tame Impala",
      master_metadata_album_album_name: "Currents",
    },
    {
      ts: "2026-12-10T19:00:00Z",
      ms_played: 1_200_000,
      master_metadata_track_name: null, // podcast episode
      master_metadata_album_artist_name: null,
      episode_name: "Some Podcast Ep",
    },
    {
      ts: "2026-12-10T18:30:45Z", // duplicate within ±120s of Let It Happen
      ms_played: 245_000,
      master_metadata_track_name: "Let It Happen",
      master_metadata_album_artist_name: "Tame Impala",
      master_metadata_album_album_name: "Currents",
    },
  ];

  const fixtureFile2 = [
    {
      ts: "2026-12-11T10:00:00Z",
      ms_played: 215_000,
      master_metadata_track_name: "The Less I Know The Better",
      master_metadata_album_artist_name: "Tame Impala",
      master_metadata_album_album_name: "Currents",
    },
  ];

  // Unauthenticated rejected
  const unauth = await app.inject({
    method: "POST",
    url: "/api/import/spotify",
    payload: fixtureFile1,
  });
  assert.equal(unauth.statusCode, 401);

  // Import multi-file payload
  const importRes = await app.inject({
    method: "POST",
    url: "/api/import/spotify",
    headers: { cookie },
    payload: { files: [fixtureFile1, fixtureFile2] },
  });
  assert.equal(importRes.statusCode, 200);
  assert.deepEqual(importRes.json(), {
    imported: 2,
    skippedDuplicates: 1,
    skippedShort: 1,
    skippedNonTrack: 1,
  });

  // Re-importing the exact same raw array deduplicates cleanly
  const reimportRes = await app.inject({
    method: "POST",
    url: "/api/import/spotify",
    headers: { cookie },
    payload: fixtureFile1,
  });
  assert.equal(reimportRes.statusCode, 200);
  assert.deepEqual(reimportRes.json(), {
    imported: 0,
    skippedDuplicates: 2,
    skippedShort: 1,
    skippedNonTrack: 1,
  });

  // Verify Asia/Kolkata timezone rolled 2026-12-10T18:30:00Z to 2026-12-11
  const music = (
    await app.inject({
      url: "/api/v1/music?range=all",
      headers: { cookie },
    })
  ).json();
  assert.equal(music.totalListens, 2);
  assert.equal(music.recentListens[0].listenedDate, "2026-12-11");
  assert.equal(music.recentListens[1].listenedDate, "2026-12-11");
  assert.equal(music.recentListens[0].source, "spotify_import");
});
