import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { buildApp } from "../src/server/app.js";
import { generateApiToken } from "../src/server/auth.js";
import * as schema from "../src/server/schema.js";
import type { FetchLike } from "../src/server/providers/index.js";

const TEST_PASSWORD = "test-admin-password-123";
const TEST_SECRET = "0123456789abcdef0123456789abcdef";

function makeTempDir(prefix = "scrobbl-logs-") {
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

test("metadata providers: TMDB, AniList, IGDB (Twitch token cache), Open Library, and local-first /api/search merge", async (t) => {
  const dir = makeTempDir();
  let twitchTokenCalls = 0;
  let openLibraryUserAgent = "";
  let lastIgdbSearchQuery = "";

  const mockFetch: FetchLike = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();

    if (url.startsWith("https://api.themoviedb.org/3/search/movie")) {
      return jsonResponse({
        results: [
          {
            id: 693134,
            title: "Dune: Part Two",
            original_title: "Dune: Part Two",
            release_date: "2024-02-27",
            poster_path: "/dune2.jpg",
          },
        ],
      });
    }

    if (url.startsWith("https://api.themoviedb.org/3/movie/693134")) {
      return jsonResponse({
        id: 693134,
        title: "Dune: Part Two",
        release_date: "2024-02-27",
        poster_path: "/dune2.jpg",
        runtime: 166,
        genres: [{ id: 878, name: "Science Fiction" }],
      });
    }

    if (url.startsWith("https://api.themoviedb.org/3/search/tv")) {
      return jsonResponse({
        results: [
          {
            id: 95396,
            name: "Severance",
            first_air_date: "2022-02-18",
            poster_path: "/sev.jpg",
          },
        ],
      });
    }

    if (url.startsWith("https://api.themoviedb.org/3/tv/95396")) {
      return jsonResponse({
        id: 95396,
        name: "Severance",
        first_air_date: "2022-02-18",
        poster_path: "/sev.jpg",
        status: "Returning Series",
        number_of_episodes: 19,
        seasons: [
          { season_number: 1, name: "Season 1", episode_count: 9 },
          { season_number: 2, name: "Season 2", episode_count: 10 },
        ],
      });
    }

    if (url === "https://graphql.anilist.co") {
      return jsonResponse({
        data: {
          Page: {
            media: [
              {
                id: 21,
                title: {
                  english: "ONE PIECE",
                  romaji: "ONE PIECE",
                },
                coverImage: { large: "https://s4.anilist.co/onepiece.jpg" },
                seasonYear: 1999,
                episodes: null,
                status: "RELEASING",
                genres: ["Action", "Adventure"],
                studios: { nodes: [{ name: "Toei Animation" }] },
              },
              {
                id: 154587,
                title: {
                  english: "Frieren: Beyond Journey's End",
                  romaji: "Sousou no Frieren",
                },
                coverImage: { large: "https://s4.anilist.co/frieren.jpg" },
                seasonYear: 2023,
                episodes: 28,
                status: "FINISHED",
                genres: ["Adventure", "Fantasy"],
                studios: { nodes: [{ name: "MADHOUSE" }] },
              },
            ],
          },
        },
      });
    }

    if (url.startsWith("https://id.twitch.tv/oauth2/token")) {
      twitchTokenCalls += 1;
      return jsonResponse({
        access_token: `twitch-token-${twitchTokenCalls}`,
        expires_in: 3600,
      });
    }

    if (url === "https://api.igdb.com/v4/games") {
      lastIgdbSearchQuery = String(init?.body ?? "");
      return jsonResponse([
        {
          id: 121,
          name: "Minecraft",
          slug: "minecraft",
          url: "https://www.igdb.com/games/minecraft",
          first_release_date: 1321574400,
          cover: { image_id: "co8fu7" },
          genres: [{ name: "Sandbox" }],
          platforms: [{ name: "PC (Microsoft Windows)" }],
        },
      ]);
    }

    if (url.startsWith("https://openlibrary.org/search.json")) {
      const headers = new Headers(init?.headers);
      openLibraryUserAgent = headers.get("user-agent") || "";
      return jsonResponse({
        docs: [
          {
            key: "/works/OL24290049W",
            title: "Project Hail Mary",
            author_name: ["Andy Weir"],
            first_publish_year: 2021,
            cover_i: 14567890,
            number_of_pages_median: 496,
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
    providers: {
      tmdbApiToken: "fake-tmdb-token",
      twitchClientId: "fake-twitch-id",
      twitchClientSecret: "fake-twitch-secret",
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

  // 1. TMDB movie search + automatic detail runtime enrichment on POST /api/logs
  const movieSearch = await app.inject({
    url: "/api/search?kind=movie&q=dune",
    headers: { cookie },
  });
  assert.equal(movieSearch.statusCode, 200);
  const movieSearchBody = movieSearch.json();
  assert.equal(movieSearchBody.providerConfigured, true);
  assert.equal(movieSearchBody.results.length, 1);
  assert.equal(movieSearchBody.results[0].source, "provider");
  assert.equal(movieSearchBody.results[0].externalId, "693134");

  const movieLog = await app.inject({
    method: "POST",
    url: "/api/logs",
    headers: { cookie },
    payload: {
      item: {
        kind: "movie",
        provider: "tmdb",
        externalId: "693134",
        title: "Dune: Part Two",
      },
      durationMinutes: 83,
    },
  });
  assert.equal(movieLog.statusCode, 201);
  const createdMovie = movieLog.json();
  // Runtime enriched to 166 via TMDB detail -> 83 / 166 = 50%
  assert.equal(createdMovie.item.runtimeMinutes, 166);
  assert.equal(createdMovie.progressPercent, 50);

  // Searching again returns the logged movie as local-first without duplicating TMDB result
  const movieSearchAfter = await app.inject({
    url: "/api/search?kind=movie&q=dune",
    headers: { cookie },
  });
  const afterBody = movieSearchAfter.json();
  assert.equal(afterBody.results.length, 1);
  assert.equal(afterBody.results[0].source, "local");
  assert.equal(afterBody.results[0].itemId, createdMovie.itemId);

  // 2. AniList: ongoing anime keeps episodeCount null, finished keeps integer count
  const animeSearch = await app.inject({
    url: "/api/search?kind=anime&q=one",
    headers: { cookie },
  });
  assert.equal(animeSearch.statusCode, 200);
  const animeResults = animeSearch.json().results;
  assert.equal(animeResults.length, 2);
  assert.equal(animeResults[0].title, "ONE PIECE");
  assert.equal(animeResults[0].episodeCount, null);
  assert.equal(animeResults[1].title, "Frieren: Beyond Journey's End");
  assert.equal(animeResults[1].subtitle, "Sousou no Frieren");
  assert.equal(animeResults[1].episodeCount, 28);

  // 3. IGDB: Twitch OAuth token cached across repeated searches
  const gameSearch1 = await app.inject({
    url: "/api/search?kind=game&q=minecraft",
    headers: { cookie },
  });
  assert.equal(gameSearch1.statusCode, 200);
  assert.equal(
    gameSearch1.json().results[0].posterUrl,
    "https://images.igdb.com/igdb/image/upload/t_cover_big/co8fu7.jpg",
  );
  assert.equal(gameSearch1.json().results[0].metadata.slug, "minecraft");
  assert.equal(
    gameSearch1.json().results[0].metadata.url,
    "https://www.igdb.com/games/minecraft",
  );
  assert.match(lastIgdbSearchQuery, /\bslug\b/);
  assert.match(lastIgdbSearchQuery, /\burl\b/);
  const gameSearch2 = await app.inject({
    url: "/api/search?kind=game&q=minecraft",
    headers: { cookie },
  });
  assert.equal(gameSearch2.statusCode, 200);
  assert.equal(twitchTokenCalls, 1);

  // 4. Open Library: polite User-Agent and pageCount mapping
  const bookSearch = await app.inject({
    url: "/api/search?kind=book&q=project+hail+mary",
    headers: { cookie },
  });
  assert.equal(bookSearch.statusCode, 200);
  assert.match(openLibraryUserAgent, /scrobbl\/0\.1 \(test@abhi\.now\)/);
  assert.equal(bookSearch.json().results[0].pageCount, 496);
  assert.equal(bookSearch.json().results[0].subtitle, "Andy Weir");
});

test("consumption logging: movie partial/full %, TV & anime ranges + next-ep suggest, games sum, book page ranges", async (t) => {
  const dir = makeTempDir();
  const app = await buildApp({
    databasePath: join(dir, "test.db"),
    adminPassword: TEST_PASSWORD,
    sessionSecret: TEST_SECRET,
    timezone: "Asia/Kolkata",
    serveStatic: false,
  });
  t.after(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const cookie = await loginAsAdmin(app);

  // --- Movie: partial watch + full watch + PATCH recalc ---
  const moviePartial = await app.inject({
    method: "POST",
    url: "/api/logs",
    headers: { cookie },
    payload: {
      item: {
        kind: "movie",
        provider: "manual",
        title: "Interstellar",
        year: 2014,
        runtimeMinutes: 169,
      },
      loggedDate: "2026-12-16",
      durationMinutes: 76,
      tags: ["first-time", "sci-fi"],
      note: "Stopped right before Miller's planet",
    },
  });
  assert.equal(moviePartial.statusCode, 201);
  const m1 = moviePartial.json();
  assert.equal(m1.progressPercent, 45);
  assert.deepEqual(m1.tags, ["first-time", "sci-fi"]);

  const movieFull = await app.inject({
    method: "POST",
    url: "/api/logs",
    headers: { cookie },
    payload: {
      itemId: m1.itemId,
      loggedDate: "2026-12-17",
      completed: true,
      rating: 9.5,
      tags: ["finished"],
    },
  });
  assert.equal(movieFull.statusCode, 201);
  const m2 = movieFull.json();
  assert.equal(m2.progressPercent, 100);
  assert.equal(m2.durationMinutes, 169);
  assert.equal(m2.rating, 9.5);

  // Updating durationMinutes recalculates progressPercent
  const patchedMovie = await app.inject({
    method: "PATCH",
    url: `/api/logs/${m1.id}`,
    headers: { cookie },
    payload: { durationMinutes: 85 },
  });
  assert.equal(patchedMovie.statusCode, 200);
  assert.equal(patchedMovie.json().progressPercent, 50.3);

  // --- TV: episode range + invalid range + suggest ---
  const tvBadRange = await app.inject({
    method: "POST",
    url: "/api/logs",
    headers: { cookie },
    payload: {
      item: { kind: "tv", provider: "manual", title: "Severance" },
      season: 2,
      epStart: 7,
      epEnd: 4,
    },
  });
  assert.equal(tvBadRange.statusCode, 400);

  const tvLog = await app.inject({
    method: "POST",
    url: "/api/logs",
    headers: { cookie },
    payload: {
      item: { kind: "tv", provider: "manual", title: "Severance" },
      loggedDate: "2026-12-17",
      season: 2,
      epStart: 4,
      epEnd: 7,
      rating: 9,
    },
  });
  assert.equal(tvLog.statusCode, 201);
  const tvData = tvLog.json();
  assert.equal(tvData.season, 2);
  assert.equal(tvData.epStart, 4);
  assert.equal(tvData.epEnd, 7);

  const tvSuggest = await app.inject({
    url: `/api/items/${tvData.itemId}/suggest`,
    headers: { cookie },
  });
  assert.equal(tvSuggest.statusCode, 200);
  assert.deepEqual(tvSuggest.json().suggestion, {
    season: 2,
    epStart: 8,
    epEnd: 8,
  });

  // --- Anime: continuous episodes, no season, suggest next ---
  const animeLog = await app.inject({
    method: "POST",
    url: "/api/logs",
    headers: { cookie },
    payload: {
      item: {
        kind: "anime",
        provider: "anilist",
        externalId: "21",
        title: "One Piece",
        episodeCount: null,
      },
      loggedDate: "2026-12-18",
      epStart: 1102,
      epEnd: 1105,
    },
  });
  assert.equal(animeLog.statusCode, 201);
  const animeData = animeLog.json();
  assert.equal(animeData.season, null);
  assert.equal(animeData.epStart, 1102);
  assert.equal(animeData.epEnd, 1105);

  const animeSuggest = await app.inject({
    url: `/api/items/${animeData.itemId}/suggest`,
    headers: { cookie },
  });
  assert.equal(animeSuggest.statusCode, 200);
  assert.deepEqual(animeSuggest.json().suggestion, {
    season: null,
    epStart: 1106,
    epEnd: 1106,
  });

  // --- Games: session summing + store lifetime reference ---
  const g1 = await app.inject({
    method: "POST",
    url: "/api/logs",
    headers: { cookie },
    payload: {
      item: { kind: "game", provider: "manual", title: "Minecraft: Java Edition" },
      loggedDate: "2026-12-16",
      durationMinutes: 195,
      tags: ["endless", "co-op"],
    },
  });
  assert.equal(g1.statusCode, 201);
  const gameItemId = g1.json().itemId as string;

  const g2 = await app.inject({
    method: "POST",
    url: "/api/logs",
    headers: { cookie },
    payload: {
      itemId: gameItemId,
      loggedDate: "2026-12-18",
      durationMinutes: 90,
      tags: ["endless"],
    },
  });
  assert.equal(g2.statusCode, 201);

  // Add a simulated Steam lifetime baseline to verify /api/v1/items/:id shows it
  app.scrobblDb.db
    .insert(schema.gameSyncState)
    .values({
      id: randomUUID(),
      platform: "steam",
      externalGameId: "1145350",
      itemId: gameItemId,
      gameName: "Minecraft: Java Edition",
      lastPlaytimeMinutes: 8520,
      lastPlayedAt: Date.now(),
      syncedAt: Date.now(),
    })
    .run();

  const gameDetail = await app.inject({
    url: `/api/v1/items/${gameItemId}`,
    headers: { cookie },
  });
  assert.equal(gameDetail.statusCode, 200);
  const gameDetailBody = gameDetail.json();
  assert.equal(gameDetailBody.totals.logCount, 2);
  assert.equal(gameDetailBody.totals.totalMinutes, 285);
  assert.equal(gameDetailBody.storeLifetime.length, 1);
  assert.equal(gameDetailBody.storeLifetime[0].playtimeMinutes, 8520);

  // --- Books: page range -> pagesRead + progressPercent + pageStart suggestion ---
  const bookLog = await app.inject({
    method: "POST",
    url: "/api/logs",
    headers: { cookie },
    payload: {
      item: {
        kind: "book",
        provider: "openlibrary",
        externalId: "/works/OL24290049W",
        title: "Project Hail Mary",
        subtitle: "Andy Weir",
        pageCount: 480,
      },
      loggedDate: "2026-12-18",
      pageStart: 1,
      pageEnd: 48,
      rating: 8.5,
    },
  });
  assert.equal(bookLog.statusCode, 201);
  const b1 = bookLog.json();
  assert.equal(b1.pagesRead, 48);
  assert.equal(b1.progressPercent, 10);

  const bookSuggest = await app.inject({
    url: `/api/items/${b1.itemId}/suggest`,
    headers: { cookie },
  });
  assert.equal(bookSuggest.statusCode, 200);
  assert.deepEqual(bookSuggest.json().suggestion, {
    pageStart: 49,
    pageCount: 480,
  });

  // Item PATCH override works
  const patchedItem = await app.inject({
    method: "PATCH",
    url: `/api/items/${b1.itemId}`,
    headers: { cookie },
    payload: { pageCount: 496 },
  });
  assert.equal(patchedItem.statusCode, 200);
  assert.equal(patchedItem.json().pageCount, 496);

  // --- Read API: overview, diary filters & cursor pagination, feeds, ETag 304, export ---
  const readToken = generateApiToken("read");
  app.scrobblDb.db
    .insert(schema.apiTokens)
    .values({
      id: randomUUID(),
      label: "abhi.now",
      scope: "read",
      tokenHash: readToken.hash,
      tokenPrefix: readToken.prefix,
      createdAt: Date.now(),
    })
    .run();
  const readHeaders = { authorization: `Bearer ${readToken.raw}` };

  const overview = await app.inject({
    url: "/api/v1/overview?range=all",
    headers: readHeaders,
  });
  assert.equal(overview.statusCode, 200);
  const ov = overview.json();
  assert.equal(ov.kpis.movies.count, 2);
  assert.equal(ov.kpis.movies.totalMinutes, 254); // 85 + 169
  assert.equal(ov.kpis.tv.episodes, 4);
  assert.equal(ov.kpis.anime.episodes, 4);
  assert.equal(ov.kpis.games.totalMinutes, 285);
  assert.equal(ov.kpis.games.sessions, 2);
  assert.equal(ov.kpis.books.pagesRead, 48);
  assert.equal(ov.topGames.length, 1);
  assert.equal(ov.topGames[0].totalMinutes, 285);

  // Daily activity aggregates time spent (in minutes), not entry counts
  const activityByDate = new Map(
    ov.dailyActivity.map((point: { date: string; [k: string]: unknown }) => [
      point.date,
      point,
    ]),
  );
  assert.deepEqual(activityByDate.get("2026-12-16"), {
    date: "2026-12-16",
    movie: 85,
    tv: 0,
    anime: 0,
    game: 195,
    book: 0,
    music: 0,
    total: 280,
  });
  assert.deepEqual(activityByDate.get("2026-12-17"), {
    date: "2026-12-17",
    movie: 169,
    tv: 180,
    anime: 0,
    game: 0,
    book: 0,
    music: 0,
    total: 349,
  });
  assert.deepEqual(activityByDate.get("2026-12-18"), {
    date: "2026-12-18",
    movie: 0,
    tv: 0,
    anime: 96,
    game: 90,
    book: 72,
    music: 0,
    total: 258,
  });

  // ETag + 304 revalidation
  const etag = overview.headers["etag"] as string;
  assert.ok(etag && etag.startsWith('W/"'));
  assert.match(overview.headers["cache-control"] as string, /^private,/);
  const revalidated = await app.inject({
    url: "/api/v1/overview?range=all",
    headers: { ...readHeaders, "if-none-match": etag },
  });
  assert.equal(revalidated.statusCode, 304);

  // Diary filtering by tag & search & pagination
  const taggedDiary = await app.inject({
    url: "/api/v1/diary?tag=endless",
    headers: readHeaders,
  });
  assert.equal(taggedDiary.statusCode, 200);
  assert.equal(taggedDiary.json().totalCount, 2);
  assert.ok(taggedDiary.json().availableTags.includes("endless"));

  const page1 = await app.inject({
    url: "/api/v1/diary?limit=3",
    headers: readHeaders,
  });
  const p1 = page1.json();
  assert.equal(p1.totalCount, 7);
  assert.ok(p1.nextCursor);
  const page2 = await app.inject({
    url: `/api/v1/diary?limit=3&cursor=${encodeURIComponent(p1.nextCursor)}`,
    headers: readHeaders,
  });
  const p2 = page2.json();
  const p1Ids = new Set(
    p1.days.flatMap((d: { entries: { id: string }[] }) =>
      d.entries.map((e) => e.id),
    ),
  );
  const p2Ids = p2.days.flatMap((d: { entries: { id: string }[] }) =>
    d.entries.map((e) => e.id),
  );
  assert.equal(p2Ids.length, 3);
  for (const id of p2Ids) {
    assert.ok(!p1Ids.has(id), "Cursor pagination must not repeat entries");
  }

  // Feeds
  const feedJson = await app.inject({
    url: "/api/v1/feed.json",
    headers: readHeaders,
  });
  assert.equal(feedJson.statusCode, 200);
  assert.match(
    feedJson.headers["content-type"] as string,
    /application\/feed\+json/,
  );
  assert.equal(feedJson.json().items.length, 7);

  const feedXml = await app.inject({
    url: "/api/v1/feed.xml",
    headers: readHeaders,
  });
  assert.equal(feedXml.statusCode, 200);
  assert.match(
    feedXml.headers["content-type"] as string,
    /application\/atom\+xml/,
  );
  assert.match(feedXml.body, /<feed xmlns="http:\/\/www\.w3\.org\/2005\/Atom">/);
  assert.match(feedXml.body, /One Piece \(Ep 1102–1105\)/);

  // Settings & Export
  const updatedSettings = await app.inject({
    method: "PATCH",
    url: "/api/settings",
    headers: { cookie },
    payload: {
      displayName: "Abhigyan",
      username: "abhi",
      bio: "Watching, playing, reading",
    },
  });
  assert.equal(updatedSettings.statusCode, 200);
  assert.equal(updatedSettings.json().profile.displayName, "Abhigyan");

  const exported = await app.inject({
    url: "/api/export",
    headers: { cookie },
  });
  assert.equal(exported.statusCode, 200);
  assert.match(
    exported.headers["content-disposition"] as string,
    /scrobbl-export-/,
  );
  const snap = exported.json();
  assert.equal(snap.version, 1);
  assert.equal(snap.profile.displayName, "Abhigyan");
  assert.equal(snap.mediaItems.length, 5);
  assert.equal(snap.consumptionLogs.length, 7);

  // Delete log
  const del = await app.inject({
    method: "DELETE",
    url: `/api/logs/${m2.id}`,
    headers: { cookie },
  });
  assert.equal(del.statusCode, 200);
  assert.deepEqual(del.json(), { ok: true, id: m2.id });
});

test("now-playing hides expired music and inactive games", async (t) => {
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
  const now = Date.now();

  app.scrobblDb.db
    .insert(schema.musicNowPlaying)
    .values({
      id: 1,
      trackName: "Nude",
      artistName: "Radiohead",
      albumName: "In Rainbows",
      durationMs: 255_000,
      artUrl: null,
      updatedAt: now - 600_000,
      expiresAt: now - 10_000, // expired
    })
    .run();

  app.scrobblDb.db
    .insert(schema.gameNowPlaying)
    .values({
      id: 1,
      platform: "steam",
      externalGameId: "1145350",
      itemId: null,
      gameName: "Hades II",
      posterUrl: null,
      startedAt: now - 300_000,
      updatedAt: now,
      active: true,
    })
    .run();

  const res = await app.inject({
    url: "/api/v1/now-playing",
    headers: { cookie },
  });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.equal(body.music, null);
  assert.equal(body.game.gameName, "Hades II");
});

test("overview dailyActivity measures music by listening time rather than scrobble count", async (t) => {
  const dir = makeTempDir();
  const app = await buildApp({
    databasePath: join(dir, "test.db"),
    adminPassword: TEST_PASSWORD,
    sessionSecret: TEST_SECRET,
    timezone: "UTC",
    serveStatic: false,
  });
  t.after(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const cookie = await loginAsAdmin(app);

  // Insert 10 short tracks (2 minutes each = 20 min total) and 1 track with missing duration (3.5 min default)
  const dayStart = Date.UTC(2026, 11, 18, 12, 0, 0);
  app.scrobblDb.insertMusicListensBatch(
    [
      ...Array.from({ length: 10 }, (_, idx) => ({
        listenedAt: dayStart + idx * 180_000,
        listenedDate: "2026-12-18",
        trackName: `Track ${idx}`,
        artistName: "Artist",
        albumName: "Album",
        durationMs: 120_000,
        recordingMbid: null,
        releaseMbid: null,
        artistMbid: null,
        source: "listenbrainz" as const,
      })),
      {
        listenedAt: dayStart + 10 * 180_000,
        listenedDate: "2026-12-18",
        trackName: "Unknown Length",
        artistName: "Artist",
        albumName: null,
        durationMs: null,
        recordingMbid: null,
        releaseMbid: null,
        artistMbid: null,
        source: "listenbrainz" as const,
      },
    ],
    120_000,
    dayStart,
  );

  // Add a single 2-hour game session on the same day
  const gameLog = await app.inject({
    method: "POST",
    url: "/api/logs",
    headers: { cookie },
    payload: {
      item: { kind: "game", provider: "manual", title: "Hades II" },
      loggedDate: "2026-12-18",
      durationMinutes: 120,
    },
  });
  assert.equal(gameLog.statusCode, 201);

  const overview = await app.inject({
    url: "/api/v1/overview?range=all",
    headers: { cookie },
  });
  assert.equal(overview.statusCode, 200);
  const point = overview
    .json()
    .dailyActivity.find((d: { date: string }) => d.date === "2026-12-18");

  // 10 * 2m + 3.5m = 23.5m -> 24m music vs 120m game (instead of 11 vs 1)
  assert.equal(point.music, 24);
  assert.equal(point.game, 120);
  assert.equal(point.total, 144);
});

test("media item overrides: title/hide cover/local poster upload survive upsert, apply to Steam Now Playing & Read API, and clean up on reset", async (t) => {
  const dir = makeTempDir("scrobbl-overrides-");
  const app = await buildApp({
    databasePath: join(dir, "test.db"),
    adminPassword: TEST_PASSWORD,
    sessionSecret: TEST_SECRET,
    publicOrigin: "https://scrobbl.example.com",
    timezone: "UTC",
    serveStatic: false,
  });
  t.after(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const cookie = await loginAsAdmin(app);
  const readToken = generateApiToken("read");
  app.scrobblDb.db
    .insert(schema.apiTokens)
    .values({
      id: randomUUID(),
      label: "abhi.now",
      scope: "read",
      tokenHash: readToken.hash,
      tokenPrefix: readToken.prefix,
      createdAt: Date.now(),
    })
    .run();
  const readHeaders = { authorization: `Bearer ${readToken.raw}` };

  // Create a synced-style Steam game with an upstream cover
  const createdLog = await app.inject({
    method: "POST",
    url: "/api/logs",
    headers: { cookie },
    payload: {
      item: {
        kind: "game",
        provider: "manual",
        externalId: "steam:3241660",
        title: "R.E.P.O.",
        posterUrl: "https://cdn.example.com/repo-original.jpg",
      },
      loggedDate: "2026-12-19",
      durationMinutes: 75,
    },
  });
  assert.equal(createdLog.statusCode, 201);
  const itemId = createdLog.json().itemId as string;

  // Override title and hide cover (posterUrl: null)
  const hideRes = await app.inject({
    method: "PATCH",
    url: `/api/items/${itemId}`,
    headers: { cookie },
    payload: {
      title: "REPO",
      posterUrl: null,
    },
  });
  assert.equal(hideRes.statusCode, 200);
  assert.equal(hideRes.json().title, "REPO");
  assert.equal(hideRes.json().posterUrl, null);
  assert.deepEqual(hideRes.json().overrides, {
    title: "REPO",
    posterUrl: null,
  });

  // Upstream re-upsert must NOT clobber title override or restore hidden cover
  const afterUpsert = app.scrobblDb.upsertMediaItem({
    kind: "game",
    provider: "manual",
    externalId: "steam:3241660",
    title: "R.E.P.O.",
    posterUrl: "https://cdn.example.com/repo-original.jpg",
  });
  assert.equal(afterUpsert.title, "REPO");
  assert.equal(afterUpsert.posterUrl, null);

  // Item detail preserves upstream alongside resolved item
  const detailRes = await app.inject({
    url: `/api/v1/items/${itemId}`,
    headers: { cookie },
  });
  assert.equal(detailRes.statusCode, 200);
  const detail = detailRes.json();
  assert.equal(detail.item.title, "REPO");
  assert.equal(detail.item.posterUrl, null);
  assert.equal(detail.upstream.title, "R.E.P.O.");
  assert.equal(
    detail.upstream.posterUrl,
    "https://cdn.example.com/repo-original.jpg",
  );

  // Active game Now Playing respects overridden title and hidden cover
  app.scrobblDb.setGameNowPlaying({
    platform: "steam",
    externalGameId: "3241660",
    itemId,
    gameName: "R.E.P.O.",
    posterUrl: "https://cdn.example.com/repo-original.jpg",
    startedAt: Date.now() - 60_000,
    updatedAt: Date.now(),
    active: true,
  });
  const npHidden = await app.inject({
    url: "/api/v1/now-playing",
    headers: readHeaders,
  });
  assert.equal(npHidden.statusCode, 200);
  assert.equal(npHidden.json().game.gameName, "REPO");
  assert.equal(npHidden.json().game.posterUrl, null);

  // Diary search matches both overridden and original title
  const searchByOverride = await app.inject({
    url: "/api/v1/diary?q=REPO",
    headers: readHeaders,
  });
  assert.equal(searchByOverride.json().totalCount, 1);
  const searchByOriginal = await app.inject({
    url: "/api/v1/diary?q=R.E.P.O.",
    headers: readHeaders,
  });
  assert.equal(searchByOriginal.json().totalCount, 1);

  // Reject invalid magic bytes on poster upload
  const badUpload = await app.inject({
    method: "POST",
    url: `/api/items/${itemId}/poster`,
    headers: { cookie, "content-type": "image/png" },
    payload: Buffer.from("not-really-a-png-file"),
  });
  assert.equal(badUpload.statusCode, 400);

  // Upload a valid 1x1 PNG local poster
  const pngBytes = Buffer.from(
    "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082",
    "hex",
  );
  const uploadRes = await app.inject({
    method: "POST",
    url: `/api/items/${itemId}/poster`,
    headers: { cookie, "content-type": "image/png" },
    payload: pngBytes,
  });
  assert.equal(uploadRes.statusCode, 200);
  const uploadedItem = uploadRes.json();
  assert.ok(uploadedItem.localPoster && uploadedItem.localPoster.endsWith(".png"));
  assert.equal(
    uploadedItem.posterUrl,
    `/api/v1/posters/${uploadedItem.localPoster}`,
  );
  const storedFilePath = join(dir, "posters", uploadedItem.localPoster);
  assert.equal(existsSync(storedFilePath), true);

  // Poster endpoint enforces requireRead and serves exact bytes with ETag
  const unauthPoster = await app.inject({
    url: uploadedItem.posterUrl,
  });
  assert.equal(unauthPoster.statusCode, 401);

  const tokenPoster = await app.inject({
    url: uploadedItem.posterUrl,
    headers: readHeaders,
  });
  assert.equal(tokenPoster.statusCode, 200);
  assert.equal(tokenPoster.headers["content-type"], "image/png");
  assert.deepEqual(tokenPoster.rawPayload, pngBytes);
  const posterEtag = tokenPoster.headers["etag"] as string;
  const cachedPoster = await app.inject({
    url: uploadedItem.posterUrl,
    headers: { ...readHeaders, "if-none-match": posterEtag },
  });
  assert.equal(cachedPoster.statusCode, 304);

  // External Read API (token auth) expands local poster path to absolute PUBLIC_ORIGIN URL
  const tokenOverview = await app.inject({
    url: "/api/v1/overview?range=all",
    headers: readHeaders,
  });
  const expectedAbsUrl = `https://scrobbl.example.com/api/v1/posters/${uploadedItem.localPoster}`;
  assert.equal(tokenOverview.json().topGames[0].item.posterUrl, expectedAbsUrl);
  assert.equal(tokenOverview.json().gameNowPlaying.posterUrl, expectedAbsUrl);

  const tokenFeed = await app.inject({
    url: "/api/v1/feed.json",
    headers: readHeaders,
  });
  assert.equal(tokenFeed.json().items[0].image, expectedAbsUrl);

  // Browser session cookie keeps local poster URL relative for same-origin/dev-proxy compatibility
  const cookieOverview = await app.inject({
    url: "/api/v1/overview?range=all",
    headers: { cookie },
  });
  assert.equal(
    cookieOverview.json().topGames[0].item.posterUrl,
    `/api/v1/posters/${uploadedItem.localPoster}`,
  );

  // Reset all overrides restores upstream title & cover and deletes local poster file from disk
  const resetRes = await app.inject({
    method: "PATCH",
    url: `/api/items/${itemId}`,
    headers: { cookie },
    payload: { resetAll: true },
  });
  assert.equal(resetRes.statusCode, 200);
  assert.equal(resetRes.json().title, "R.E.P.O.");
  assert.equal(
    resetRes.json().posterUrl,
    "https://cdn.example.com/repo-original.jpg",
  );
  assert.equal(resetRes.json().localPoster, null);
  assert.equal(resetRes.json().overrides, null);
  assert.equal(existsSync(storedFilePath), false);
});

test("canonical external URLs and Read API automatic IGDB slug/url backfill", async (t) => {
  const dir = makeTempDir();
  let igdbGamesRequests = 0;
  let failIgdb = false;

  const mockFetch: FetchLike = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();

    if (url.startsWith("https://id.twitch.tv/oauth2/token")) {
      return jsonResponse({ access_token: "twitch-tok", expires_in: 3600 });
    }

    if (url === "https://api.igdb.com/v4/games") {
      igdbGamesRequests += 1;
      if (failIgdb) {
        return jsonResponse({ error: "IGDB unavailable" }, 503);
      }
      const body = String(init?.body ?? "");
      const records = [];
      if (body.includes("135400")) {
        records.push({
          id: 135400,
          name: "Minecraft",
          slug: "minecraft--1",
          url: "https://www.igdb.com/games/minecraft--1",
          genres: [{ name: "Sandbox" }],
          platforms: [{ name: "PC (Microsoft Windows)" }],
        });
      }
      if (body.includes("228530")) {
        records.push({
          id: 228530,
          name: "Hades II",
          slug: "hades-ii",
          genres: [{ name: "Roguelike" }],
          platforms: [{ name: "PC" }],
        });
      }
      return jsonResponse(records);
    }

    return jsonResponse({ error: `Unexpected URL: ${url}` }, 404);
  };

  const app = await buildApp({
    databasePath: join(dir, "test.db"),
    adminPassword: TEST_PASSWORD,
    sessionSecret: TEST_SECRET,
    publicOrigin: "https://scrobbl.example.com",
    providers: {
      twitchClientId: "tid",
      twitchClientSecret: "tsec",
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
  const readToken = generateApiToken("read");
  app.scrobblDb.createApiTokenRecord({
    label: "abhi.now",
    scope: "read",
    tokenHash: readToken.hash,
    tokenPrefix: readToken.prefix,
  });
  const readHeaders = { authorization: `Bearer ${readToken.raw}` };

  // Seed legacy IGDB item already in DB without slug/url in metadata
  const legacyMinecraft = app.scrobblDb.upsertMediaItem({
    kind: "game",
    provider: "igdb",
    externalId: "135400",
    title: "Minecraft",
    metadata: {
      genres: ["Simulator", "Adventure"],
      platforms: ["PC (Microsoft Windows)"],
      steamAppId: "999999",
    },
  });
  // Before backfill, steamAppId still acts as a Steam fallback externalUrl
  assert.equal(
    legacyMinecraft.externalUrl,
    "https://store.steampowered.com/app/999999",
  );

  // Seed items across all other providers + manual custom URL + plain manual
  const steamManual = app.scrobblDb.upsertMediaItem({
    kind: "game",
    provider: "manual",
    externalId: "steam:3241660",
    title: "R.E.P.O.",
    metadata: { steamAppId: "3241660" },
  });
  const customManual = app.scrobblDb.upsertMediaItem({
    kind: "game",
    provider: "manual",
    title: "Indie Jam Game",
    metadata: { url: "https://example.itch.io/indie-jam" },
  });
  const plainManual = app.scrobblDb.upsertMediaItem({
    kind: "game",
    provider: "manual",
    title: "Local Board Game",
  });
  const tmdbMovie = app.scrobblDb.upsertMediaItem({
    kind: "movie",
    provider: "tmdb",
    externalId: "693134",
    title: "Dune: Part Two",
  });
  const anilistAnime = app.scrobblDb.upsertMediaItem({
    kind: "anime",
    provider: "anilist",
    externalId: "21",
    title: "ONE PIECE",
  });
  const openLibraryBook = app.scrobblDb.upsertMediaItem({
    kind: "book",
    provider: "openlibrary",
    externalId: "/works/OL24290049W",
    title: "Project Hail Mary",
  });

  assert.equal(
    steamManual.externalUrl,
    "https://store.steampowered.com/app/3241660",
  );
  assert.equal(customManual.externalUrl, "https://example.itch.io/indie-jam");
  assert.equal(plainManual.externalUrl, null);
  assert.equal(tmdbMovie.externalUrl, "https://www.themoviedb.org/movie/693134");
  assert.equal(anilistAnime.externalUrl, "https://anilist.co/anime/21");
  assert.equal(
    openLibraryBook.externalUrl,
    "https://openlibrary.org/works/OL24290049W",
  );

  const now = Date.now();
  app.scrobblDb.createConsumptionLog({
    itemId: legacyMinecraft.id,
    kind: "game",
    loggedAt: now,
    loggedDate: "2026-12-21",
    durationMinutes: 90,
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
    source: "manual",
  });
  app.scrobblDb.setGameNowPlaying({
    platform: "steam",
    externalGameId: "999999",
    itemId: legacyMinecraft.id,
    gameName: "Minecraft",
    posterUrl: null,
    startedAt: now - 600_000,
    updatedAt: now,
    active: true,
  });

  // First Read API fetch automatically backfills legacy IGDB item in a single batch
  const overviewRes = await app.inject({
    url: "/api/v1/overview?range=all",
    headers: readHeaders,
  });
  assert.equal(overviewRes.statusCode, 200);
  assert.equal(igdbGamesRequests, 1);

  const overview = overviewRes.json();
  assert.equal(
    overview.topGames[0].item.metadata.slug,
    "minecraft--1",
  );
  assert.equal(
    overview.topGames[0].item.metadata.url,
    "https://www.igdb.com/games/minecraft--1",
  );
  // Preserves existing metadata keys!
  assert.deepEqual(overview.topGames[0].item.metadata.genres, [
    "Simulator",
    "Adventure",
  ]);
  assert.equal(overview.topGames[0].item.metadata.steamAppId, "999999");
  assert.equal(
    overview.topGames[0].item.externalUrl,
    "https://www.igdb.com/games/minecraft--1",
  );
  assert.equal(
    overview.gameNowPlaying.externalUrl,
    "https://www.igdb.com/games/minecraft--1",
  );

  // Subsequent Read API calls hit SQLite only (0 additional IGDB queries)
  const [diaryRes, itemRes, nowPlayingRes, feedJsonRes, feedXmlRes] =
    await Promise.all([
      app.inject({ url: "/api/v1/diary?kind=game", headers: readHeaders }),
      app.inject({
        url: `/api/v1/items/${legacyMinecraft.id}`,
        headers: readHeaders,
      }),
      app.inject({ url: "/api/v1/now-playing", headers: readHeaders }),
      app.inject({ url: "/api/v1/feed.json", headers: readHeaders }),
      app.inject({ url: "/api/v1/feed.xml", headers: readHeaders }),
    ]);

  assert.equal(igdbGamesRequests, 1);
  assert.equal(
    diaryRes.json().days[0].entries[0].item.externalUrl,
    "https://www.igdb.com/games/minecraft--1",
  );
  assert.equal(
    itemRes.json().item.externalUrl,
    "https://www.igdb.com/games/minecraft--1",
  );
  assert.equal(
    nowPlayingRes.json().game.externalUrl,
    "https://www.igdb.com/games/minecraft--1",
  );
  assert.equal(
    feedJsonRes.json().items[0].external_url,
    "https://www.igdb.com/games/minecraft--1",
  );
  assert.match(
    feedXmlRes.payload,
    /<link href="https:\/\/www\.igdb\.com\/games\/minecraft--1" rel="related"\/>/,
  );

  // Direct POST /api/logs with IGDB externalId (no metadata.url/slug) enriches via IGDB
  // Even when IGDB returns only slug (no url), URL is derived cleanly
  const hadesLog = await app.inject({
    method: "POST",
    url: "/api/logs",
    headers: { cookie },
    payload: {
      item: {
        kind: "game",
        provider: "igdb",
        externalId: "228530",
        title: "Hades II",
      },
      durationMinutes: 60,
    },
  });
  assert.equal(hadesLog.statusCode, 201);
  assert.equal(igdbGamesRequests, 2);
  assert.equal(hadesLog.json().item.metadata.slug, "hades-ii");
  assert.equal(
    hadesLog.json().item.metadata.url,
    "https://www.igdb.com/games/hades-ii",
  );
  assert.equal(
    hadesLog.json().item.externalUrl,
    "https://www.igdb.com/games/hades-ii",
  );

  // When IGDB is down during backfill of another legacy item, Read API still succeeds
  // and respects retry cooldown instead of hammering IGDB on every request
  app.scrobblDb.upsertMediaItem({
    kind: "game",
    provider: "igdb",
    externalId: "9999999",
    title: "Unreachable Game",
  });
  failIgdb = true;

  const degraded1 = await app.inject({
    url: "/api/v1/diary",
    headers: readHeaders,
  });
  assert.equal(degraded1.statusCode, 200);
  assert.equal(igdbGamesRequests, 3);

  const degraded2 = await app.inject({
    url: "/api/v1/diary",
    headers: readHeaders,
  });
  assert.equal(degraded2.statusCode, 200);
  assert.equal(igdbGamesRequests, 3);
});
