import { existsSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";
import {
  normalizeArtworkAlbumKey,
  ScrobblDatabase,
} from "../src/server/db/index.js";
import {
  addDaysToDateString,
  dateStringToTimestampMs,
  formatDateInTimezone,
} from "../src/server/dates.js";
import * as schema from "../src/server/db/schema.js";

const TIMEZONE = process.env.TZ || "Asia/Kolkata";
const targetArg = process.argv[2] || process.env.DEMO_DATABASE_PATH || "data/demo.db";
const demoDbPath = resolve(targetArg);
const prodDbPath = resolve(process.env.DATABASE_PATH || "data/scrobbl.db");

if (demoDbPath === prodDbPath && !process.argv.includes("--allow-prod")) {
  console.error(
    `Refusing to seed production database (${prodDbPath}). Pass a separate path like data/demo.db.`,
  );
  process.exit(1);
}

for (const suffix of ["", "-wal", "-shm"]) {
  const filePath = `${demoDbPath}${suffix}`;
  if (existsSync(filePath)) {
    rmSync(filePath, { force: true });
  }
}

const db = new ScrobblDatabase(demoDbPath);

try {
  const now = Date.now();
  const today = formatDateInTimezone(now, TIMEZONE);

  db.updateProfileSettings(
    {
      displayName: "Abhigyan (Demo)",
      username: "abhi",
      bio: "Chronological media consumption diary — synthetic demo dataset.",
      timezone: TIMEZONE,
    },
    TIMEZONE,
    now,
  );

  // Media items across all 5 categories
  const dune2 = db.upsertMediaItem({
    kind: "movie",
    provider: "tmdb",
    externalId: "693134",
    title: "Dune: Part Two",
    subtitle: "Denis Villeneuve",
    year: 2024,
    runtimeMinutes: 166,
    posterUrl: "https://image.tmdb.org/t/p/w500/1pdfLvkbY9ohJlCjQH2CZjjYVvJ.jpg",
  });

  const pastLives = db.upsertMediaItem({
    kind: "movie",
    provider: "tmdb",
    externalId: "666277",
    title: "Past Lives",
    subtitle: "Celine Song",
    year: 2023,
    runtimeMinutes: 106,
    posterUrl: "https://image.tmdb.org/t/p/w500/k3waqVXSnvCZWfJYNtdamTgTtTA.jpg",
  });

  const severance = db.upsertMediaItem({
    kind: "tv",
    provider: "tmdb",
    externalId: "95396",
    title: "Severance",
    year: 2022,
    episodeCount: null,
    posterUrl: "https://image.tmdb.org/t/p/w500/lFf6LLrQjYldcZItzOkGmMMigP7.jpg",
  });

  const onePiece = db.upsertMediaItem({
    kind: "anime",
    provider: "anilist",
    externalId: "21",
    title: "ONE PIECE",
    subtitle: "Toei Animation",
    year: 1999,
    episodeCount: null,
    posterUrl:
      "https://s4.anilist.co/file/anilistcdn/media/anime/cover/medium/nx21-tXMN3Y20PIL9.jpg",
  });

  const frieren = db.upsertMediaItem({
    kind: "anime",
    provider: "anilist",
    externalId: "154587",
    title: "Frieren: Beyond Journey's End",
    subtitle: "Sousou no Frieren",
    year: 2023,
    episodeCount: 28,
    posterUrl:
      "https://s4.anilist.co/file/anilistcdn/media/anime/cover/medium/bx154587-gHSraOSa0nBI.jpg",
  });

  const minecraft = db.upsertMediaItem({
    kind: "game",
    provider: "igdb",
    externalId: "121",
    title: "Minecraft: Java Edition",
    subtitle: "PC (Microsoft Windows)",
    year: 2011,
    posterUrl: "https://images.igdb.com/igdb/image/upload/t_cover_big/co8fu7.jpg",
    metadata: {
      slug: "minecraft",
      url: "https://www.igdb.com/games/minecraft",
    },
  });

  const hades2 = db.upsertMediaItem({
    kind: "game",
    provider: "igdb",
    externalId: "228530",
    title: "Hades II",
    subtitle: "PC (Microsoft Windows)",
    year: 2024,
    posterUrl:
      "https://cdn.cloudflare.steamstatic.com/steam/apps/1145350/library_600x900_2x.jpg",
    metadata: {
      slug: "hades-ii",
      url: "https://www.igdb.com/games/hades-ii",
      steamAppId: "1145350",
    },
  });

  const alanWake2 = db.upsertMediaItem({
    kind: "game",
    provider: "manual",
    externalId: "epic:alan-wake-2",
    title: "Alan Wake 2",
    subtitle: "Remedy Entertainment",
    year: 2023,
  });

  const hailMary = db.upsertMediaItem({
    kind: "book",
    provider: "openlibrary",
    externalId: "/works/OL24290049W",
    title: "Project Hail Mary",
    subtitle: "Andy Weir",
    year: 2021,
    pageCount: 496,
    posterUrl: "https://covers.openlibrary.org/b/id/14567890-L.jpg",
  });

  const dayTs = (daysAgo: number, hourOffset = 0) => {
    const d = addDaysToDateString(today, -daysAgo);
    return {
      loggedDate: d,
      loggedAt: dateStringToTimestampMs(d, TIMEZONE) + hourOffset * 3_600_000,
    };
  };

  // Seed consumption logs across the last 28 days
  const seedLogs: Array<Parameters<ScrobblDatabase["createConsumptionLog"]>[0]> =
    [
      // Movies
      {
        itemId: dune2.id,
        kind: "movie",
        ...dayTs(14, 2),
        durationMinutes: 75,
        progressPercent: 45.2,
        season: null,
        epStart: null,
        epEnd: null,
        pageStart: null,
        pageEnd: null,
        pagesRead: null,
        rating: null,
        note: "Watched the first half late night, saving the desert sequences for tomorrow.",
        tags: ["rewatch", "sci-fi"],
        source: "manual",
      },
      {
        itemId: dune2.id,
        kind: "movie",
        ...dayTs(13, 3),
        durationMinutes: 166,
        progressPercent: 100,
        season: null,
        epStart: null,
        epEnd: null,
        pageStart: null,
        pageEnd: null,
        pagesRead: null,
        rating: 9.5,
        note: "Sound design still hits like a truck.",
        tags: ["rewatch", "finished"],
        source: "manual",
      },
      {
        itemId: pastLives.id,
        kind: "movie",
        ...dayTs(4, 2),
        durationMinutes: 106,
        progressPercent: 100,
        season: null,
        epStart: null,
        epEnd: null,
        pageStart: null,
        pageEnd: null,
        pagesRead: null,
        rating: 9.0,
        note: "Quietly devastating ending.",
        tags: ["first-time", "finished"],
        source: "manual",
      },
      // TV
      {
        itemId: severance.id,
        kind: "tv",
        ...dayTs(10, 1),
        durationMinutes: null,
        progressPercent: null,
        season: 2,
        epStart: 1,
        epEnd: 3,
        pageStart: null,
        pageEnd: null,
        pagesRead: null,
        rating: 9.0,
        note: "Season 2 opener picks up right where it left off.",
        tags: ["first-time"],
        source: "manual",
      },
      {
        itemId: severance.id,
        kind: "tv",
        ...dayTs(3, 1),
        durationMinutes: null,
        progressPercent: null,
        season: 2,
        epStart: 4,
        epEnd: 6,
        pageStart: null,
        pageEnd: null,
        pagesRead: null,
        rating: 9.5,
        note: null,
        tags: ["first-time"],
        source: "manual",
      },
      // Anime
      {
        itemId: onePiece.id,
        kind: "anime",
        ...dayTs(8, 0),
        durationMinutes: null,
        progressPercent: null,
        season: null,
        epStart: 1102,
        epEnd: 1105,
        pageStart: null,
        pageEnd: null,
        pagesRead: null,
        rating: 8.5,
        note: "Egghead animation keeps getting wilder.",
        tags: ["ongoing"],
        source: "manual",
      },
      {
        itemId: onePiece.id,
        kind: "anime",
        ...dayTs(1, 0),
        durationMinutes: null,
        progressPercent: null,
        season: null,
        epStart: 1106,
        epEnd: 1108,
        pageStart: null,
        pageEnd: null,
        pagesRead: null,
        rating: null,
        note: null,
        tags: ["ongoing"],
        source: "manual",
      },
      {
        itemId: frieren.id,
        kind: "anime",
        ...dayTs(6, 2),
        durationMinutes: null,
        progressPercent: null,
        season: null,
        epStart: 25,
        epEnd: 28,
        pageStart: null,
        pageEnd: null,
        pagesRead: null,
        rating: 9.5,
        note: "Cozy and bittersweet finale.",
        tags: ["finished"],
        source: "manual",
      },
      // Games (manual + Steam + Epic)
      {
        itemId: minecraft.id,
        kind: "game",
        ...dayTs(12, 3),
        durationMinutes: 195,
        progressPercent: null,
        season: null,
        epStart: null,
        epEnd: null,
        pageStart: null,
        pageEnd: null,
        pagesRead: null,
        rating: null,
        note: "Built the iron farm and rail tunnel to the mesa biome.",
        tags: ["endless", "co-op"],
        source: "manual",
      },
      {
        itemId: minecraft.id,
        kind: "game",
        ...dayTs(5, 4),
        durationMinutes: 140,
        progressPercent: null,
        season: null,
        epStart: null,
        epEnd: null,
        pageStart: null,
        pageEnd: null,
        pagesRead: null,
        rating: null,
        note: null,
        tags: ["endless"],
        source: "manual",
      },
      {
        itemId: hades2.id,
        kind: "game",
        ...dayTs(2, 3),
        durationMinutes: 115,
        progressPercent: null,
        season: null,
        epStart: null,
        epEnd: null,
        pageStart: null,
        pageEnd: null,
        pagesRead: null,
        rating: 9.0,
        note: "Cleared Chronos with the Sister Blades.",
        tags: ["endless"],
        source: "steam",
      },
      {
        itemId: hades2.id,
        kind: "game",
        ...dayTs(0, -1),
        durationMinutes: 85,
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
        source: "steam",
      },
      {
        itemId: alanWake2.id,
        kind: "game",
        ...dayTs(7, 2),
        durationMinutes: 130,
        progressPercent: null,
        season: null,
        epStart: null,
        epEnd: null,
        pageStart: null,
        pageEnd: null,
        pagesRead: null,
        rating: 9.0,
        note: "We Sing chapter was unforgettable.",
        tags: ["first-time"],
        source: "epic",
      },
      // Books
      {
        itemId: hailMary.id,
        kind: "book",
        ...dayTs(9, -2),
        durationMinutes: null,
        progressPercent: 9.7,
        season: null,
        epStart: null,
        epEnd: null,
        pageStart: 1,
        pageEnd: 48,
        pagesRead: 48,
        rating: null,
        note: "Hooked from chapter one.",
        tags: ["sci-fi", "first-time"],
        source: "manual",
      },
      {
        itemId: hailMary.id,
        kind: "book",
        ...dayTs(4, -1),
        durationMinutes: null,
        progressPercent: 26.6,
        season: null,
        epStart: null,
        epEnd: null,
        pageStart: 49,
        pageEnd: 132,
        pagesRead: 84,
        rating: 8.5,
        note: null,
        tags: ["sci-fi"],
        source: "manual",
      },
      {
        itemId: hailMary.id,
        kind: "book",
        ...dayTs(0, -2),
        durationMinutes: null,
        progressPercent: 40.3,
        season: null,
        epStart: null,
        epEnd: null,
        pageStart: 133,
        pageEnd: 200,
        pagesRead: 68,
        rating: null,
        note: "Rocky shows up!",
        tags: ["sci-fi"],
        source: "manual",
      },
    ];

  for (const log of seedLogs) {
    db.createConsumptionLog(log, log.loggedAt);
  }

  // Store lifetime baselines + live Steam Now Playing
  db.upsertGameSyncState({
    platform: "steam",
    externalGameId: "1145350",
    itemId: hades2.id,
    gameName: "Hades II",
    lastPlaytimeMinutes: 4320, // 72h lifetime on Steam
    lastPlayedAt: now - 300_000,
    syncedAt: now,
  });
  db.upsertGameSyncState({
    platform: "epic",
    externalGameId: "alan-wake-2",
    itemId: alanWake2.id,
    gameName: "Alan Wake 2",
    lastPlaytimeMinutes: 1140, // 19h lifetime on Epic
    lastPlayedAt: dayTs(7, 2).loggedAt,
    syncedAt: now,
  });
  db.setGameNowPlaying({
    platform: "steam",
    externalGameId: "1145350",
    itemId: hades2.id,
    gameName: "Hades II",
    posterUrl: hades2.posterUrl,
    startedAt: now - 22 * 60_000,
    updatedAt: now,
    active: true,
  });

  // Synthetic music scrobbles across 24 days
  const sampleTracks = [
    {
      artistName: "Radiohead",
      trackName: "Weird Fishes/Arpeggi",
      albumName: "In Rainbows",
      durationMs: 318_000,
    },
    {
      artistName: "Radiohead",
      trackName: "Reckoner",
      albumName: "In Rainbows",
      durationMs: 290_000,
    },
    {
      artistName: "Daft Punk",
      trackName: "Instant Crush",
      albumName: "Random Access Memories",
      durationMs: 337_000,
    },
    {
      artistName: "Daft Punk",
      trackName: "Touch",
      albumName: "Random Access Memories",
      durationMs: 498_000,
    },
    {
      artistName: "Tame Impala",
      trackName: "Let It Happen",
      albumName: "Currents",
      durationMs: 466_000,
    },
    {
      artistName: "Nujabes",
      trackName: "Feather",
      albumName: "Modal Soul",
      durationMs: 175_000,
    },
    {
      artistName: "Nujabes",
      trackName: "Luv(sic.) pt3",
      albumName: "Modal Soul",
      durationMs: 336_000,
    },
    {
      artistName: "Fred again..",
      trackName: "Delilah (pull me out of this)",
      albumName: "Actual Life 3",
      durationMs: 251_000,
    },
  ];

  const musicBatch: Parameters<ScrobblDatabase["insertMusicListensBatch"]>[0] =
    [];
  for (let daysAgo = 0; daysAgo < 24; daysAgo++) {
    const date = addDaysToDateString(today, -daysAgo);
    const baseMs = dateStringToTimestampMs(date, TIMEZONE);
    const playsForDay = 3 + ((daysAgo * 7) % 6);
    for (let j = 0; j < playsForDay; j++) {
      const track = sampleTracks[(daysAgo * 3 + j) % sampleTracks.length];
      const listenedAt = baseMs + j * 420_000 - (daysAgo === 0 ? 3_600_000 : 0);
      musicBatch.push({
        listenedAt,
        listenedDate: formatDateInTimezone(listenedAt, TIMEZONE),
        trackName: track.trackName,
        artistName: track.artistName,
        albumName: track.albumName,
        durationMs: track.durationMs,
        recordingMbid: null,
        releaseMbid: null,
        artistMbid: null,
        source: daysAgo > 10 ? "spotify_import" : "listenbrainz",
      });
    }
  }
  const musicResult = db.insertMusicListensBatch(musicBatch, 120_000, now);

  // Cache placeholder artwork miss/found entries so UI stays snappy
  db.setArtworkCache({
    cacheKey: normalizeArtworkAlbumKey("Radiohead", "In Rainbows"),
    artUrl:
      "https://coverartarchive.org/release/6d704a7d-f159-4e71-904b-57a7e0619627/front-250",
    status: "found",
    fetchedAt: now,
  });

  // Active music Now Playing (1 hour expiry for demo inspection)
  db.setMusicNowPlaying({
    trackName: "Weird Fishes/Arpeggi",
    artistName: "Radiohead",
    albumName: "In Rainbows",
    durationMs: 318_000,
    artUrl:
      "https://coverartarchive.org/release/6d704a7d-f159-4e71-904b-57a7e0619627/front-250",
    updatedAt: now,
    expiresAt: now + 3_600_000,
  });

  // Ensure api_tokens table has one demo read token entry (revoked so no accidental live key)
  db.db
    .insert(schema.apiTokens)
    .values({
      id: randomUUID(),
      label: "abhi.now (demo)",
      scope: "read",
      tokenHash: `demo-${randomUUID()}`,
      tokenPrefix: "scr_r_de",
      createdAt: now - 86_400_000,
      lastUsedAt: now - 120_000,
      revokedAt: null,
    })
    .run();

  console.log(`Seeded demo database at ${demoDbPath}`);
  console.log(
    `  - ${seedLogs.length} consumption logs across movies, TV, anime, games, and books`,
  );
  console.log(`  - ${musicResult.inserted} music scrobbles + live Now Playing`);
  console.log(`Run with: DATABASE_PATH=${demoDbPath} pnpm start`);
} finally {
  db.close();
}
