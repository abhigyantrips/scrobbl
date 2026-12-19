# `scrobbl` — Architecture & Implementation Plan

> A single-owner, **private-dashboard + token-authenticated read API** personal media consumption tracker and ListenBrainz-compatible music scrobble receiver, built to run cleanly on a Raspberry Pi (`jalebi`) alongside `annu` and power the consumption pages on `abhi.now`.

---

## 1. Goals & Product Principles

Most self-hosted media trackers (Yamtrack, Ryot, Loomkeep) treat media as a **completion backlog**—forcing "Playthrough 1", "952h left to go" on sandbox games like Minecraft, or "X hours left to watch" on ongoing anime like One Piece.

`scrobbl` flips the model to a **chronological consumption diary & stats hub**, private to you in the dashboard and exposed via a clean **scoped Read API** for `abhi.now`:

1. **Log what actually happened, on the day it happened.**
   - **Movies** (TMDB): duration watched in minutes (auto-calculating `%` of TMDB runtime), or a one-click full watch (`100%`).
   - **TV Shows** (TMDB): season + episode range (`S02 E04–E07`), pre-filled from your last logged episode.
   - **Anime** (AniList): episode range (`Ep 1102–1105`)—kept strictly separate from TV, with no fake "time remaining" on ongoing series.
   - **Games** (IGDB + automatic **Steam** & **Epic Games** sync): dated play sessions in hours & minutes (`3h 15m`), with **no** playthrough numbers, completion bars, or time-to-beat ceilings. Supports both manual logging (e.g. Minecraft) and automatic server-side playtime diffing from Steam & Epic Games.
   - **Books** (Open Library): page range (`p. 1–48`), pages read, or percentage.
   - **Music** (ListenBrainz-compatible ingestion): high-frequency automatic scrobbles + live *Now Playing* status. No manual ratings, notes, or tags.
2. **Optional context, zero clutter.**
   - Non-music logs support an optional **rating** (`0.5–10` in `0.5` steps), optional **short diary note**, and optional non-intrusive **tags** (e.g. `rewatch`, `first-time`, `endless`, `finished`, `co-op`).
3. **Private dashboard, API-first publishing (exact `annu` model).**
   - The `scrobbl` web UI (`/`, `/diary`, `/music`, `/item/:id`, `/settings`) is **private behind `ADMIN_PASSWORD` login**—unauthenticated visitors only see `/login`, identical to `annu`.
   - Public presentation lives on **`abhi.now`**, which pulls structured JSON (overview stats, daily diary, per-title history, music listens, live Now Playing) from `/api/v1/*` using a dedicated **read-only API token** (`Authorization: Bearer <token>`).
   - No user registration, no public profile UI bloat, and full control over how `abhi.now` renders and caches your data.
4. **Decoupled scrobbling.**
   - `scrobbl` exposes a ListenBrainz-compatible HTTP API (`submit-listens`, `validate-token`) so external scrobblers (**Pano Scrobbler**, **Web Scrobbler**, **`rescrobbled`**, **Navidrome**, or **`multi-scrobbler`**) push plays into it without `scrobbl` having to babysit Spotify OAuth tokens.

---

## 2. Architecture & Stack (Parity with `annu`)

`scrobbl` intentionally mirrors [`annu`](https://github.com/abhigyantrips/annu) so operational habits, scripts, styling, and deployment are identical across `jalebi`.

| Layer | Choice | Notes |
| --- | --- | --- |
| **Runtime & Package Manager** | Node.js `>=22`, `pnpm@12.14.0`, TypeScript `5.9` | Exact match with `annu` |
| **HTTP Server** | **Fastify 5** (`@fastify/cookie`, `@fastify/rate-limit`, `@fastify/static`) | Serves `/api/*`, `/apis/listenbrainz/*`, `/health`, and built SPA `dist/public` |
| **Database** | **SQLite (`better-sqlite3`, WAL mode)** + **Drizzle ORM** (`drizzle-kit`) | Synchronous in main process (no `db-worker.ts` thread pool needed—write concurrency is low) |
| **Validation & Shared Types** | **Zod v4** + `src/shared/types.ts` | Shared contracts between Fastify handlers and React queries |
| **Frontend** | **React 19** + **Vite 6** + **TanStack Router** + **TanStack Query** | File-based auto-code-split routing, identical to `annu` |
| **Styling & UI** | **Tailwind CSS v4** + **shadcn (`base-nova` / `@base-ui/react`)** + **Hugeicons** + **Inter / Noto Serif** | Same visual family & light/dark `theme.js` toggle as `annu` |
| **Charts** | **Recharts 3** | Activity heatmaps, hours/episodes over time, listening trends |
| **Testing** | Node `tsx --test tests/*.test.ts` + `tsc --noEmit` | Fast, zero-framework test suite matching `annu` |
| **Container** | Single multi-stage `node:22-bookworm-slim` image (`linux/arm64` / local build) | Non-root `node` user, bind-mounted `./data:/app/data`, ~50–80 MB RAM |

### Repository Layout

```text
scrobbl/
├── PLAN.md
├── Dockerfile
├── docker-compose.yml            # jalebi production compose (proxy/web Traefik labels)
├── compose.yaml                  # local loopback dev/self-host template
├── .env.example
├── package.json
├── pnpm-workspace.yaml
├── drizzle.config.ts
├── components.json               # shadcn base-nova + hugeicons
├── vite.config.ts
├── drizzle/                      # generated SQL migrations (applied on startup)
├── scripts/
│   ├── dev.mjs                   # launches Fastify (watch) + Vite concurrently
│   ├── build.mjs                 # Vite frontend + esbuild server bundle
│   ├── backup.mjs                # online SQLite .backup helper
│   └── seed.ts                   # optional synthetic demo DB (separate file)
├── src/
│   ├── shared/
│   │   ├── types.ts              # shared API DTOs & media kind enums
│   │   └── validation.ts         # shared Zod schemas (log payloads, filters)
│   ├── server/
│   │   ├── index.ts              # bootstrap, env validation, graceful shutdown
│   │   ├── app.ts                # Fastify instance, auth, rate-limit, static SPA
│   │   ├── schema.ts             # Drizzle SQLite tables & indexes
│   │   ├── database.ts           # DB connection (WAL, foreign_keys), migrations, queries
│   │   ├── auth.ts               # ADMIN_PASSWORD + persisted session.key HMAC cookies
│   │   ├── providers/
│   │   │   ├── index.ts          # unified search/detail router
│   │   │   ├── tmdb.ts           # Movies & TV (TMDB Read Access Token)
│   │   │   ├── anilist.ts        # Anime (AniList public GraphQL)
│   │   │   ├── igdb.ts           # Games (Twitch OAuth client credentials + IGDB v4)
│   │   │   ├── openlibrary.ts    # Books (Open Library Search + Works/Editions)
│   │   │   └── artwork.ts        # Async music album art lookup (Deezer + Cover Art Archive)
│   │   ├── sync/
│   │   │   ├── scheduler.ts      # In-process background polling loop (Steam + Epic)
│   │   │   ├── diff-engine.ts    # Playtime baseline & snapshot-diff → dated game sessions
│   │   │   ├── steam.ts          # Steam Web API (owned/recent playtime + live Now Playing)
│   │   │   └── epic.ts           # Epic Games OAuth + Library Service playtime poller
│   │   ├── routes/
│   │   │   ├── auth.ts           # /api/auth/*
│   │   │   ├── read-api.ts       # /api/v1/* (overview, diary, items/:id, music, now-playing, feed.*) — cookie OR read token
│   │   │   ├── logs.ts           # /api/logs CRUD + /api/search (admin cookie)
│   │   │   ├── listenbrainz.ts   # /apis/listenbrainz/1/* (validate-token, submit-listens, listens) — scrobble/read token
│   │   │   ├── game-sync.ts      # /api/sync/steam, /api/sync/epic, /api/epic/connect, /api/games/session
│   │   │   └── admin.ts          # /api/tokens, /api/import/spotify, /api/export, /api/settings
│   │   └── importers/
│   │       └── spotify.ts        # Spotify Extended Streaming History JSON importer
│   └── web/                      # React 19 SPA (mirrors annu's src/dashboard)
│       ├── index.html
│       ├── main.tsx
│       ├── style.css
│       ├── public/theme.js
│       ├── lib/
│       │   ├── api.ts
│       │   ├── queries.ts
│       │   ├── format.ts
│       │   └── theme.tsx
│       ├── components/
│       │   ├── ui/               # shadcn base-nova primitives
│       │   ├── nav-header.tsx
│       │   ├── now-playing-bar.tsx
│       │   ├── quick-log-modal.tsx
│       │   └── media-poster.tsx
│       ├── features/
│       │   ├── overview/
│       │   ├── diary/
│       │   ├── music/
│       │   ├── item/
│       │   ├── auth/
│       │   └── settings/
│       └── routes/
│           ├── __root.tsx        # Auth gate (redirects to /login when signed out, like annu)
│           ├── index.tsx         # /        (Private Overview Dashboard)
│           ├── diary.tsx         # /diary   (Chronological Daily Feed)
│           ├── music.tsx         # /music   (Music Stats & Recent Scrobbles)
│           ├── item.$id.tsx      # /item/:id (Title History Page)
│           ├── login.tsx         # /login
│           └── settings.tsx      # /settings (API/scrobble tokens, Steam/Epic sync, imports, export)
└── tests/
    ├── auth.test.ts
    ├── logs.test.ts
    ├── game-sync.test.ts
    ├── listenbrainz.test.ts
    └── importers.test.ts
```

---

## 3. Data Model (`src/server/schema.ts`)

All timestamps are stored as integer Unix milliseconds (matching `annu`), alongside a denormalized `logged_date` / `listened_date` (`YYYY-MM-DD` in `TZ`, default `Asia/Kolkata`) so daily grouping, streaks, and heatmaps run as simple indexed SQL queries.

### `media_items`
Cached canonical metadata for any title you have logged at least once (so the dashboard and `abhi.now` API reads never depend on external APIs being online).

| Column | Type | Notes |
| --- | --- | --- |
| `id` | `text PK` | ULID / nanoid |
| `kind` | `text NOT NULL` | `'movie' \| 'tv' \| 'anime' \| 'game' \| 'book'` |
| `provider` | `text NOT NULL` | `'tmdb' \| 'anilist' \| 'igdb' \| 'openlibrary' \| 'manual'` |
| `external_id` | `text NOT NULL` | Provider ID (or generated slug for `manual`) |
| `title` | `text NOT NULL` | Canonical display title |
| `subtitle` | `text` | Author (books), studio/director, or romaji title (anime) |
| `year` | `integer` | Release / first-air / publish year |
| `poster_url` | `text` | Upstream cover/poster URL |
| `local_poster` | `text` | Optional cached filename in `./data/posters/` |
| `runtime_minutes` | `integer` | Movie runtime (used to compute `%` from minutes watched) |
| `page_count` | `integer` | Book page count (used to compute `%` from pages read) |
| `episode_count` | `integer` | Nullable (ongoing anime/TV stay `NULL`—never used for "hours left") |
| `metadata_json` | `text` | Extra non-indexed info (genres, platforms, season list for picker) |
| `created_at` | `integer NOT NULL` | Unix ms |
| `updated_at` | `integer NOT NULL` | Unix ms |

- **Unique index:** `(provider, kind, external_id)`
- **Index:** `(kind, title)`

### `consumption_logs`
The core diary table. Every row represents one real-world consumption event on a given day.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | `text PK` | ULID / nanoid |
| `item_id` | `text NOT NULL FK → media_items.id` | `ON DELETE CASCADE` |
| `kind` | `text NOT NULL` | Denormalized copy of `media_items.kind` for fast category filters |
| `logged_at` | `integer NOT NULL` | Unix ms (defaults to `now`, editable date/time) |
| `logged_date` | `text NOT NULL` | `YYYY-MM-DD` in configured `TZ` |
| `duration_minutes` | `integer` | **Games** (session length) & **Movies** (minutes watched) |
| `progress_percent` | `real` | **Movies** (`0–100`, auto-derived from `duration_minutes / runtime_minutes` or set to `100` for full watch) & **Books** (optional) |
| `season` | `integer` | **TV** (optional for Anime) |
| `ep_start` | `integer` | **TV / Anime** (e.g. `4` for ep 4–7, or `4` for single ep 4) |
| `ep_end` | `integer` | **TV / Anime** (e.g. `7`; equals `ep_start` for a single episode) |
| `page_start` | `integer` | **Books** (optional range start) |
| `page_end` | `integer` | **Books** (optional range end) |
| `pages_read` | `integer` | **Books** (explicit count or derived `page_end - page_start + 1`) |
| `rating` | `real` | Optional, `0.5`–`10.0` (step `0.5`) |
| `note` | `text` | Optional short diary note (plain text / lightweight markdown) |
| `tags_json` | `text NOT NULL DEFAULT '[]'` | JSON string array of lowercase tags (e.g. `["rewatch", "endless"]`) |
| `source` | `text NOT NULL DEFAULT 'manual'` | `'manual' \| 'steam' \| 'epic' \| 'webhook'` |
| `created_at` | `integer NOT NULL` | Unix ms |
| `updated_at` | `integer NOT NULL` | Unix ms |

- **Indexes:**
  - `(logged_date DESC, logged_at DESC)` — powers `/diary`
  - `(kind, logged_date DESC)` — powers category tabs & overview stats
  - `(item_id, logged_at DESC)` — powers `/item/:id` & smart next-episode prefill

### `game_sync_state`
Tracks cumulative playtime baselines from external game stores (**Steam** and **Epic Games**) so periodic polls can compute accurate session deltas without creating giant fake logs on first connect.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | `text PK` | ULID / nanoid |
| `platform` | `text NOT NULL` | `'steam' \| 'epic'` |
| `external_game_id` | `text NOT NULL` | Steam `appid` or Epic `artifactId` |
| `item_id` | `text FK → media_items.id` | Resolved `media_items` row (matched via IGDB or store metadata) |
| `game_name` | `text NOT NULL` | Store display title |
| `last_playtime_minutes` | `integer NOT NULL` | Latest cumulative playtime reported by Steam/Epic |
| `last_played_at` | `integer` | Upstream `rtime_last_played` (Steam) or last delta timestamp |
| `synced_at` | `integer NOT NULL` | Unix ms of last poll |

- **Unique index:** `(platform, external_game_id)`
- **Index:** `(item_id)` — lets `/item/:id` display *"Steam lifetime: 142h"* cleanly alongside dated diary sessions.

### `game_now_playing`
Single-row table (`id = 1`) updated by Steam's `GetPlayerSummaries` poller.

- Columns: `id`, `platform` (`'steam'`), `external_game_id`, `item_id`, `game_name`, `poster_url`, `started_at`, `updated_at`, `active` (boolean).

### `music_listens`
Append-only scrobble log populated by the ListenBrainz endpoint and historical importers.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | `text PK` | ULID / nanoid |
| `listened_at` | `integer NOT NULL` | Unix ms (from ListenBrainz `listened_at * 1000`) |
| `listened_date` | `text NOT NULL` | `YYYY-MM-DD` in configured `TZ` |
| `track_name` | `text NOT NULL` | |
| `artist_name` | `text NOT NULL` | |
| `album_name` | `text` | |
| `duration_ms` | `integer` | Optional track duration from payload or art lookup |
| `recording_mbid` | `text` | Optional MusicBrainz Recording ID |
| `release_mbid` | `text` | Optional MusicBrainz Release ID |
| `artist_mbid` | `text` | Optional MusicBrainz Artist ID |
| `source` | `text NOT NULL` | `'listenbrainz' \| 'spotify_import' \| 'lbz_import'` |
| `norm_key` | `text NOT NULL` | Lowercased `artist::track` for fast grouping & deduping |
| `created_at` | `integer NOT NULL` | Unix ms |

- **Indexes:**
  - `(listened_at DESC)`
  - `(listened_date DESC)`
  - `(norm_key, listened_at)` — used for ±120s duplicate rejection on ingest
  - `(artist_name, listened_date)` & `(album_name, listened_date)` — top artists/albums queries

### `music_now_playing`
Single-row table (`id = 1`) updated by `listen_type: "playing_now"`.

- Columns: `id`, `track_name`, `artist_name`, `album_name`, `duration_ms`, `art_url`, `updated_at`, `expires_at`.
- Automatically treated as inactive once `now > expires_at` (`updated_at + max(duration_ms, 300_000)`).

### `artwork_cache`
Prevents redundant external API calls for music album/artist art.

- Columns: `cache_key PK` (normalized `artist::album` or `mbid:<release_mbid>`), `art_url`, `local_file`, `status` (`'found' | 'miss'`), `fetched_at`.
- Lookups run asynchronously after accepting a scrobble (`200 OK` is never delayed by art fetching).

### `api_tokens`
Scoped bearer tokens for external integrations (both `abhi.now` read access and scrobbler write access).

- Columns: `id PK`, `label` (e.g. `"abhi.now website"`, `"Pano Scrobbler Phone"`), `scope` (`'read' | 'scrobble'`), `token_hash` (SHA-256 hex), `token_prefix` (first 8 chars for display), `created_at`, `last_used_at`, `revoked_at`.
- **`read` scope:** Read-only access to `/api/v1/*` (powers `abhi.now` without ever exposing write/admin capabilities).
- **`scrobble` scope:** Write access only to `/apis/listenbrainz/1/*` and `POST /api/games/session` (cannot read your diary or settings).
- Raw token is shown **once** at creation time.

### `app_settings`
Key-value store (`key PK`, `value_json`, `updated_at`) for profile metadata returned by `/api/v1/overview` (display name, tagline/bio, timezone override) and encrypted Epic OAuth credentials.

---

## 4. Metadata Providers (`src/server/providers/`)

All metadata search runs server-side behind admin auth (`GET /api/search`), keeping API keys off the client.

1. **Movies & TV — TMDB (`TMDB_API_TOKEN`)**
   - `GET https://api.themoviedb.org/3/search/movie` and `/search/tv`
   - Detail fetch on selection (`/movie/:id`, `/tv/:id`) captures `runtime` (movies) and season/episode counts (TV picker helper).
2. **Anime — AniList GraphQL (no API key required)**
   - `POST https://graphql.anilist.co` querying `Media(search, type: ANIME)` for `id`, `title { english romaji }`, `coverImage { large }`, `seasonYear`, `episodes`, `status`, `genres`.
   - Completely separate from TMDB TV so anime uses continuous episode numbers cleanly (e.g. One Piece ep 1102–1105) and ongoing shows store `episode_count = null`.
3. **Games — IGDB via Twitch (`TWITCH_CLIENT_ID`, `TWITCH_CLIENT_SECRET`)**
   - Fetches and caches an app access token from `https://id.twitch.tv/oauth2/token` (auto-refreshed before expiry).
   - Queries `POST https://api.igdb.com/v4/games` for `name, first_release_date, cover.image_id, genres.name, platforms.name`; maps cover URL to `https://images.igdb.com/igdb/image/upload/t_cover_big/{image_id}.jpg`.
4. **Books — Open Library (no API key; sends polite `User-Agent` using `API_CONTACT`)**
   - Searches `https://openlibrary.org/search.json?q=...&fields=key,title,author_name,first_publish_year,cover_i,number_of_pages_median&limit=10`.
   - Maps cover to `https://covers.openlibrary.org/b/id/{cover_i}-L.jpg` and caches `number_of_pages_median` as `page_count` (editable if your edition differs).
5. **Manual Entry Fallback**
   - Every category allows creating a `provider = 'manual'` item (title, optional year, optional poster URL, optional runtime/pages) so obscure/unlisted media is never blocked.
6. **Music Artwork Enrichment (lazy, non-blocking)**
   - On new scrobble with uncached `(artist, album)`:
     1. If `release_mbid` is present, check Cover Art Archive (`https://coverartarchive.org/release/{mbid}/front-250`).
     2. Otherwise query Deezer's public search API (`https://api.deezer.com/search/album?q=...`) for album art.
     3. Cache result (or `'miss'` with 30-day retry TTL) in `artwork_cache`.

---

## 5. ListenBrainz-Compatible Scrobbling API

Designed as a drop-in target for **Pano Scrobbler**, **Web Scrobbler**, **`rescrobbled`**, **Navidrome**, and **`multi-scrobbler`**.

### Endpoints
- `GET /apis/listenbrainz/1/validate-token`
  - Reads `Authorization: Token <raw_token>` (also tolerates `Bearer <raw_token>`).
  - Returns `{ code: 200, message: "Token valid.", valid: true, user_name: "<profile_username>" }` or `401` if invalid/revoked.
- `POST /apis/listenbrainz/1/submit-listens`
  - Auth via `Authorization: Token <raw_token>`, rate-limited sensibly (`120 req/min`).
  - Supports all 3 ListenBrainz payload modes:
    - `listen_type: "playing_now"` → updates `music_now_playing` (returns `{ status: "ok" }`).
    - `listen_type: "single"` → validates & inserts 1 listen into `music_listens`, clears `music_now_playing` if it matches, triggers async artwork lookup.
    - `listen_type: "import"` → batch-inserts an array of listens in a single SQLite transaction (skips duplicates cleanly).
  - **Deduplication:** Before inserting `(norm_key, listened_at)`, checks if a row with the same `norm_key` exists within `±120_000 ms`; if so, silently skips it and still returns `{ status: "ok" }` so retry loops never spam duplicates.
- `GET /apis/listenbrainz/1/user/:username/listens`
  - Requires `Authorization: Token <token>` (`read` or `scrobble` scope) or admin session cookie; returns recent listens in ListenBrainz JSON shape for verification or external widgets.

### Historical Importers (`/api/import/*`, Admin only)
- **Spotify Extended Streaming History (`POST /api/import/spotify`):**
  - Accepts one or more `Streaming_History_Audio_*.json` files.
  - Filters out skips (`ms_played < 30_000`) and non-track rows (`master_metadata_track_name === null`).
  - Inserts in batched SQLite transactions with the same `norm_key` + timestamp deduplication.
  - Returns `{ imported, skippedDuplicates, skippedShort }`.

---

## 5b. Automatic Game Play-Log Syncing (Steam & Epic Games)

Runs 100% server-side inside the `scrobbl` Docker container on `jalebi` via `src/server/sync/scheduler.ts`—no desktop companion daemon required.

### Shared Snapshot-Diff Engine (`src/server/sync/diff-engine.ts`)
Neither Steam nor Epic exposes a per-session timestamped play-log API—both expose **cumulative lifetime playtime** per game. `scrobbl` turns that into clean dated sessions automatically:

1. **Initial baseline:** On first sync for a `(platform, external_game_id)`, `scrobbl` writes `last_playtime_minutes` to `game_sync_state` **without** creating a fake historical diary entry (so your 400h Steam backlog doesn't dump onto today's date; lifetime total is shown separately on `/item/:id`).
2. **Delta detection:** On subsequent polls, if `currentMinutes > last_playtime_minutes`:
   - Computes `delta = currentMinutes - last_playtime_minutes`.
   - Resolves or creates the matching `media_items` row (IGDB lookup first, falling back to store metadata + cover art).
   - **Session coalescing:** If an auto-synced log (`source = platform`) for the same `item_id` was created or updated within the last **60 minutes**, `scrobbl` adds `delta` to that session's `duration_minutes` instead of fragmenting one 2-hour play session into eight 15-minute entries. Otherwise, it inserts a new `consumption_logs` row with `duration_minutes = delta` and `logged_at = rtime_last_played || now`.
   - Updates `game_sync_state.last_playtime_minutes = currentMinutes`.

### 1. Steam Integration (`src/server/sync/steam.ts`)
Uses the official Steam Web API with `STEAM_API_KEY` + `STEAM_ID` (64-bit SteamID, same setup as Yamtrack; requires Steam profile *Game details* set to Public):

- **Live status poll (every 3 min):** Calls `ISteamUser/GetPlayerSummaries/v2`.
  - If `gameid` / `gameextrainfo` is present → updates `game_now_playing` (`active = true`) so the dashboard and `/api/v1/now-playing` expose a live **"Playing: Hades II"** status.
  - When a previously active game clears (`gameid` disappears) → immediately triggers a Steam playtime sync so the just-finished session lands in `/diary` within minutes.
- **Playtime poll (every 15 min, configurable via `GAME_SYNC_INTERVAL_MIN`):**
  - Calls `IPlayerService/GetRecentlyPlayedGames/v1` (fast, lightweight) and `GetOwnedGames/v1?include_appinfo=1&include_played_free_games=1` (baseline & full sync).
  - Resolves `appid` → IGDB via IGDB's `external_games` (`category = 1` = Steam) for unified metadata, with fallback to Steam vertical cover art (`https://cdn.cloudflare.steamstatic.com/steam/apps/{appid}/library_600x900_2x.jpg`).

### 2. Epic Games Integration (`src/server/sync/epic.ts`)
> **API reality check:** Epic Online Services (EOS) developer keys (`api.epicgames.dev`) are for game studios shipping their own games and do **not** expose a Steam-style `GetOwnedGames` personal playtime API. To pull personal Epic Games Store play logs server-side from Docker (the same mechanism used by Legendary, Playnite's Epic plugin, and GOG Galaxy), `scrobbl` uses Epic's **Launcher OAuth + Library Service API**.

- **One-time connect in `/settings`:**
  1. Click **"Connect Epic Games"** in `/settings` (opens Epic's official redirect URL returning a one-time `authorizationCode`).
  2. Paste the code into `/settings` → `scrobbl` exchanges it server-side at `account-public-service-prod03.ol.epicgames.com/account/api/oauth/token` and persists `{ accountId, accessToken, refreshToken, expiresAt }` in `app_settings` (encrypted using `session.key`).
  3. On each poll, `scrobbl` automatically refreshes `accessToken` using `refreshToken`. If Epic ever invalidates the refresh token (`401`), `/settings` flags **"Epic Games: Reconnect needed"** without disrupting anything else.
- **Playtime & library poll (every 15–30 min):**
  - Queries `GET https://library-service.live.use1a.on.epicgames.com/library/api/public/playtime/account/{accountId}/all` (returns `{ artifactId, totalTime }` in seconds).
  - Resolves `artifactId` → game title via Epic's library/catalog endpoints (cached in `game_sync_state`), maps to IGDB by title/external ID, and feeds `Math.floor(totalTime / 60)` into the shared snapshot-diff engine.
- **Caveat:** Epic's backend only increments `totalTime` for games whose launcher reports cloud playtime back to Epic.

### 3. Generic Game Session Endpoint (`POST /api/games/session`)
A small (~40-line) token-authenticated endpoint reusing `api_tokens` (`scrobble` scope) (`{ title, provider?, externalId?, durationMinutes, loggedAt?, source? }`), allowing any future script or external tool to push dated play sessions directly into `scrobbl` if desired.

---

## 6. HTTP API Surface

Nothing containing your consumption data is publicly readable without authentication.

### Unauthenticated Routes (strict minimum)
- `GET /health` → `{ ok: true, db: "ok", uptimeSec }`
- `POST /api/auth/login` (rate-limited: 5 attempts / 15 min per IP; timing-safe password check)
- `GET /api/auth/me` → `{ authenticated: boolean }`

### Read API (`/api/v1/*` — Admin Session Cookie **OR** `Authorization: Bearer <read-token>`)
Designed for **both** the private `scrobbl` dashboard and server-side/build-time fetches from **`abhi.now`**. Returns stable, versioned JSON with `ETag` / short `Cache-Control: private` headers so `abhi.now` can cache aggressively and revalidate cheaply:

- `GET /api/v1/now-playing`
  - Lightweight endpoint returning active music track (`music`) and/or active Steam game (`game`)—ideal for a live status widget on `abhi.now`.
- `GET /api/v1/overview?range=7d|30d|90d|1y|all`
  - Returns profile metadata, active `nowPlaying` (music) and `gameNowPlaying` (Steam live game), category KPI counts/hours, daily stacked activity time-series + heatmap data, recent media logs (last ~12), top games by hours played, and music snapshot (recent listens + top artists/tracks/albums).
- `GET /api/v1/diary?kind=all|movie|tv|anime|game|book&tag=&q=&from=&to=&cursor=&limit=40`
  - Returns consumption logs grouped by `logged_date` (descending), joined with `media_items`, plus available tags for filter chips.
- `GET /api/v1/music?range=7d|30d|90d|1y|all&cursor=&limit=50`
  - Returns `nowPlaying`, total listens & estimated listening hours, daily listens chart, top artists, top albums, top tracks, and paginated recent listens.
- `GET /api/v1/items/:id`
  - Returns full `media_items` record, aggregate totals (total hours played, total episodes logged, watch count, average rating), optional Steam/Epic lifetime reference, and every dated `consumption_logs` entry for that title.
- `GET /api/v1/feed.json` & `GET /api/v1/feed.xml`
  - Token-authenticated JSON Feed / Atom XML of recent non-music consumption logs (if you want `abhi.now` to proxy or syndicate a feed).

### Admin-Only Routes (Admin Session Cookie only — `read` and `scrobble` tokens rejected)
- `POST /api/auth/logout`
- `GET /api/search?kind=movie|tv|anime|game|book&q=...`
  - Searches your local `media_items` first (instant results for games/shows you already log often, like Minecraft or One Piece!), merged with live upstream provider results.
- `GET /api/items/:id/suggest`
  - Returns smart defaults for the Quick-Log modal (e.g. for TV/Anime: next episode after your highest recent `ep_end`; for Books: `page_start = last page_end + 1`).
- `POST /api/logs`, `PATCH /api/logs/:id`, `DELETE /api/logs/:id`
- `PATCH /api/items/:id` — override poster/runtime/page count if upstream metadata is off.
- `GET /api/tokens`, `POST /api/tokens` (`{ label, scope: "read" | "scrobble" }`), `DELETE /api/tokens/:id`
- `GET /api/sync/status`, `POST /api/sync/steam`, `POST /api/sync/epic`
- `POST /api/epic/connect`, `DELETE /api/epic/connect`
- `POST /api/import/spotify`
- `GET /api/export` — downloads complete JSON snapshot of `media_items`, `consumption_logs`, and `music_listens`.
- `PATCH /api/settings` — profile name, tagline, timezone.

### Token-Only Ingest Routes (`scrobble` token)
- `GET /apis/listenbrainz/1/validate-token`
- `POST /apis/listenbrainz/1/submit-listens`
- `POST /api/games/session`

---

## 7. Frontend Design & UX (`src/web/`)

Follows `annu`'s editorial minimalism (`Inter` body, `Noto Serif` headings, neutral surfaces, crisp tabular numbers, subtle category accents, light/dark toggle with zero FOUC via `public/theme.js`).

### Navigation & Private Dashboard Pages
Unauthenticated visits redirect to `/login` (exact same auth gate as `annu`). Once signed in, the top bar shows: **`scrobbl` brand** · `Overview` (`/`) · `Diary` (`/diary`) · `Music` (`/music`) · `Settings` (`/settings`) · subtle **Now Playing** indicator (when active) · theme toggle · **`+ Log`** button · sign-out action.

1. **`/` — Stats & Overview Dashboard** *(private landing page once logged in)*
   - Compact profile header + live **Now Playing** strip showing active music track (album art + track + artist) and/or active Steam game (`Playing: <game>`).
   - Time-range switcher: `7D` · `30D` · `90D` · `1Y` · `ALL`.
   - **6-metric summary strip** (real consumption metrics only):
     - Movies watched (count + hours)
     - TV episodes watched
     - Anime episodes watched
     - Game hours played
     - Book pages read
     - Music scrobbles
   - **Activity Chart (Recharts):** Daily/weekly stacked bar or contribution heatmap across categories.
   - **Bento highlights grid:**
     - **Recent Diary** (last 6–8 entries with posters, dates, units, and link to `/diary`)
     - **Top Games (by hours)** in selected range (horizontal bars, zero "hours left")
     - **Music Snapshot** (Top 5 artists + Top 5 tracks + latest 5 scrobbles, link to `/music`)
     - **Recently Watched / Read** poster strip

2. **`/diary` — Chronological Daily Diary**
   - Category filter tabs (`All`, `Movies`, `TV`, `Anime`, `Games`, `Books`), tag chips, and search input.
   - Entries grouped under crisp date headers (`Fri, 18 Dec 2026`, `Thu, 17 Dec 2026`, …).
   - Compact, scannable rows showing poster thumbnail, title (links to `/item/:id`), media-native badge:
     - Movie: `100% · 2h 46m` or `45% · 1h 15m`
     - TV: `S02 E04–E07` (4 eps)
     - Anime: `Ep 1102–1105` (4 eps)
     - Game: `3h 00m`
     - Book: `p. 120–168` (`48p` / `52%`)
   - Optional rating badge, subtle tag pills, and expandable/inline diary note.
   - When signed in as admin: hover edit/delete actions right on each entry.

3. **`/music` — Music Scrobble Dashboard**
   - Live Now Playing hero card (when active).
   - Range selector (`7D` / `30D` / `90D` / `1Y` / `ALL`).
   - Listening activity chart (scrobbles/day via Recharts).
   - 3-column Top **Artists**, **Albums** (with cover art), and **Tracks**.
   - Paginated **Recent Listens** list grouped by day with exact timestamps.

4. **`/item/$id` — Title Detail & Session History**
   - Poster, year, metadata subtitle, total consumption stats (e.g. `Minecraft: Java Edition · 42h 30m logged across 18 sessions`), optional store lifetime reference (e.g. `Steam lifetime: 142h` kept separate from dated diary sessions), average rating.
   - Full chronological list of every session/episode range/watch/read you've logged for that title (with subtle `Steam` / `Epic` source badge on auto-synced sessions).
   - Admin `+ Log another` button pre-populated for this title.

5. **Global `+ Log` Quick-Capture Modal (Admin)**
   - Triggered from header button or keyboard shortcut (`n` / `Cmd+K`), built for **< 10 second logging**:
     1. **Category pills:** `Movie` · `TV` · `Anime` · `Game` · `Book`.
     2. **Title search:** Instant local matches first (previously logged titles at the top!) + live provider results with posters/years, plus a `"Create manual entry"` option.
     3. **Category-tailored input:**
        - **Movie:** Toggle `Finished (100%)` vs `Partial` (`hours` + `minutes` inputs → live `%` preview against TMDB runtime).
        - **TV:** `Season` + `Ep from` – `Ep to` (auto-suggests next episode after last log).
        - **Anime:** `Ep from` – `Ep to` (auto-suggests next episode after last log).
        - **Game:** Quick chips (`30m`, `1h`, `2h`, `3h`) + `hours` / `minutes` inputs.
        - **Book:** Mode toggle `Page range (from–to)` / `Pages read` / `%`.
     4. **Date** (defaults to today; quick `Today` / `Yesterday` buttons + date picker).
     5. **Optional collapsible row:** Rating (`0.5–10`), Tag chips (with autocomplete from your existing tags), Short note.

6. **`/settings` — Admin Panel**
   - **Game Store Sync (Steam & Epic Games):**
     - **Steam:** Shows configured status (`STEAM_API_KEY` + `STEAM_ID`), last sync time, tracked game count, and **"Sync Now"** button.
     - **Epic Games:** **"Connect Epic Games"** flow (opens Epic login link + input box for the one-time `authorizationCode`), connection/token status, **"Sync Now"**, and **"Disconnect"** button.
   - **API & Scrobble Tokens:** Create/revoke scoped tokens:
     - **`read` tokens** (e.g. for `abhi.now`) with ready-to-copy `curl` / `fetch` snippets targeting `/api/v1/overview`, `/api/v1/diary`, `/api/v1/music`, and `/api/v1/now-playing`.
     - **`scrobble` tokens** with one-click copy of the ListenBrainz endpoint (`https://consume.abhi.now/apis/listenbrainz/1`) + setup snippets for Pano Scrobbler / Web Scrobbler / `multi-scrobbler`.
   - **Provider Health:** Green/amber status badges for TMDB, AniList, IGDB, Open Library (shows missing env keys if any).
   - **Imports & Export:** Upload Spotify Extended Streaming History `.json` files (with progress & dedupe summary) and download full JSON backup export.
   - **Profile Settings:** Display name, bio, timezone.

---

## 8. Security, Deployment & `jalebi` Operations

### Security Model (Same as `annu`)
- Single `ADMIN_PASSWORD` (min 12 chars) checked via constant-time hash comparison; no default credentials.
- Session cookie (`scrobbl_session`): `HttpOnly`, `SameSite=Strict`, `Secure` when `PUBLIC_ORIGIN` starts with `https://`, HMAC-signed with a random 32-byte key auto-generated and persisted at `./data/session.key` (or `SESSION_SECRET` env var).
- `TRUST_CLOUDFLARE_HEADERS=true` behind `cloudflared` → `http://traefik:80` so Fastify rate-limiting reads real client IPs from `CF-Connecting-IP` / `X-Forwarded-For`.
- API & scrobble tokens are stored strictly as SHA-256 hashes with least-privilege scopes (`read` vs `scrobble`); `abhi.now` should call `/api/v1/*` server-side or at build time so the `read` token never ships in client-side browser bundles. All user-supplied notes/titles are rendered safely via React JSX (no raw HTML injection).

### Deployment on `jalebi` (`/home/abhigyan/projects/scrobbl/`)
- **Traefik labels:**
  - External network: `proxy`
  - Entrypoint: `web`
  - Rule: `Host(\`consume.abhi.now\`)`
  - Service port: `3000`
  - No published host ports (`ports:` omitted in production compose).
- **Backup compatibility (`JALEBI-BACKUP.md`):**
  - Bind mount `./data:/app/data` (holds `scrobbl.db`, `session.key`, `covers/`).
  - `/usr/local/sbin/backup-jalebi.sh` automatically stops `scrobbl`, backs up `/home/abhigyan/projects/scrobbl/data` with Restic, and restarts it—zero changes needed to the backup script.
  - Also includes `scripts/backup.mjs` (online SQLite `.backup`) matching `annu`.

### Environment Variables (`.env.example`)

```env
# Required
ADMIN_PASSWORD=replace-with-at-least-12-chars
PUBLIC_ORIGIN=https://consume.abhi.now

# Server & Storage
PORT=3000
DATABASE_PATH=./data/scrobbl.db
TZ=Asia/Kolkata
TRUST_CLOUDFLARE_HEADERS=true
# Optional: persisted beside DB as session.key if omitted
# SESSION_SECRET=

# Metadata Providers
# Movies & TV (free): https://www.themoviedb.org/settings/api -> API Read Access Token
TMDB_API_TOKEN=
# Games metadata via IGDB (free): https://dev.twitch.tv/console/apps
TWITCH_CLIENT_ID=
TWITCH_CLIENT_SECRET=
# Books (Open Library) & Music art (Cover Art Archive) User-Agent contact
API_CONTACT=contact@abhi.now

# Automatic Game Play-Log Sync (optional; runs inside Docker on jalebi)
# Steam (free): https://steamcommunity.com/dev/apikey + your 64-bit SteamID
STEAM_API_KEY=
STEAM_ID=
# Polling interval in minutes for Steam & Epic playtime diffing (default: 15)
GAME_SYNC_INTERVAL_MIN=15
# Epic Games connects via one-time authorization code in /settings (no static env key needed)
```

---

## 9. Phased Implementation Roadmap

### Phase 1 — Scaffold, Database & Auth (Foundation)
- Initialize project at `/run/media/abhigyantrips/projects/scrobbl` matching `annu`'s `package.json`, `pnpm-workspace.yaml`, `tsconfig.json`, `vite.config.ts`, `components.json`, `scripts/dev.mjs`, `scripts/build.mjs`, `scripts/backup.mjs`, `Dockerfile`, and `docker-compose.yml`.
- Implement Drizzle schema (`src/server/schema.ts`), startup WAL + migration runner (`src/server/database.ts`), and `ADMIN_PASSWORD` + `session.key` cookie auth (`src/server/auth.ts`).
- Wire `/health`, `/api/auth/*`, SPA static serving, and basic tests (`tests/auth.test.ts`).

### Phase 2 — Metadata Providers & Consumption Logging Backend
- Implement TMDB, AniList, IGDB (with Twitch token caching), and Open Library provider modules + unified `/api/search` (local-first + upstream merge).
- Implement `/api/logs` CRUD, `/api/items/:id/suggest`, `/api/v1/overview`, `/api/v1/diary`, `/api/v1/items/:id`, `/api/v1/now-playing`, `/api/v1/feed.json`, `/api/v1/feed.xml`, and `/api/export` (all `/api/v1/*` routes gated by admin cookie OR `read` bearer token).
- Write unit & integration tests (`tests/logs.test.ts`, `tests/auth.test.ts`) covering token scope isolation (`read` cannot write, `scrobble` cannot read, unauthenticated gets `401`), movie partial `%`, TV/anime episode ranges, game session sums, book page ranges, and next-episode suggestions.

### Phase 3 — Automatic Game Sync (Steam & Epic) + ListenBrainz Scrobbling & Importers
- Implement `game_sync_state` + `game_now_playing` and the shared snapshot-diff & session-coalescing engine (`src/server/sync/diff-engine.ts`).
- Implement Steam Web API poller (`steam.ts`: `GetPlayerSummaries`, `GetRecentlyPlayedGames`, `GetOwnedGames`, IGDB Steam AppID resolution) and Epic Games OAuth + Library Service poller (`epic.ts`: code exchange, token refresh, playtime polling) + background `scheduler.ts` + `POST /api/games/session`.
- Implement scoped `api_tokens` management (`/api/tokens`).
- Implement `/apis/listenbrainz/1/validate-token`, `/apis/listenbrainz/1/submit-listens` (`single`, `import`, `playing_now`), and `/apis/listenbrainz/1/user/:username/listens` with ±120s deduplication.
- Implement async non-blocking album art lookup (`artwork.ts` — Cover Art Archive + Deezer) with `artwork_cache`.
- Implement `/api/v1/music` analytics endpoint and `/api/import/spotify` JSON history importer.
- Write tests (`tests/game-sync.test.ts`, `tests/listenbrainz.test.ts`, `tests/importers.test.ts`) covering Steam/Epic baseline vs delta diffing, 60-minute session coalescing, Epic token refresh, and ListenBrainz/Spotify fixtures.

### Phase 4 — Frontend UI (`src/web/`)
- Set up shadcn (`base-nova`), theme toggle, private auth gate (`/login`), layout shell, and TanStack Router/Query plumbing (mirroring `annu`).
- Build the **Quick-Log Modal** (`+ Log`) with instant search and category-specific fast inputs.
- Build `/` (**Overview Dashboard** with Now Playing, KPI cards, Recharts activity chart, recent diary, top games, music snapshot).
- Build `/diary` (daily chronological feed with filters, tags, inline edit/delete).
- Build `/music` (Now Playing, top artists/albums/tracks, daily chart, recent listens).
- Build `/item/$id` (per-title history & totals) and `/settings` (scoped `read` & `scrobble` token management with `abhi.now` API snippets, Steam/Epic sync controls, Spotify importer, JSON export, provider health).

### Phase 5 — Verification, Demo Seed & `jalebi` Deploy
- Add `scripts/seed.ts` (isolated `./data/demo.db` for testing all charts/states without polluting real data).
- Run full verification: `pnpm run check`, `pnpm test`, `pnpm run build`, and local Docker container smoke test (`GET /health`, login, log creation, ListenBrainz submit-listen test).
- Deploy to `/home/abhigyan/projects/scrobbl` on `jalebi` (tearing down Loomkeep & Koito once verified), point Cloudflare Tunnel / Traefik at `consume.abhi.now`, and connect your external scrobbler(s) to `https://consume.abhi.now/apis/listenbrainz/1`.
