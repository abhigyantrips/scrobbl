import type { SpotifyImportSummary } from "../../shared/types.js";
import type { ScrobblDatabase } from "../db/index.js";
import { formatDateInTimezone } from "../dates.js";
import { HttpError } from "../log-metrics.js";
import type { ArtworkResolver } from "../providers/artwork.js";

const MIN_PLAYED_MS = 30_000;

export type SpotifyRawEntry = {
  ts?: unknown;
  ms_played?: unknown;
  master_metadata_track_name?: unknown;
  master_metadata_album_artist_name?: unknown;
  master_metadata_album_album_name?: unknown;
};

function extractRawEntries(payload: unknown): SpotifyRawEntry[] {
  if (Array.isArray(payload)) {
    return payload as SpotifyRawEntry[];
  }
  if (payload && typeof payload === "object") {
    const obj = payload as Record<string, unknown>;
    if (Array.isArray(obj.entries)) {
      return obj.entries as SpotifyRawEntry[];
    }
    if (Array.isArray(obj.files)) {
      const merged: SpotifyRawEntry[] = [];
      for (const file of obj.files) {
        if (!Array.isArray(file)) {
          throw new HttpError(
            400,
            "Each item in files must be an array of Spotify streaming history records",
          );
        }
        merged.push(...(file as SpotifyRawEntry[]));
      }
      return merged;
    }
  }
  throw new HttpError(
    400,
    "Expected a Spotify Streaming History JSON array or { files: [...] }",
  );
}

export function importSpotifyHistory(options: {
  db: ScrobblDatabase;
  payload: unknown;
  defaultTimezone: string;
  artwork?: ArtworkResolver;
  now?: number;
}): SpotifyImportSummary {
  const { db, payload, defaultTimezone, artwork } = options;
  const now = options.now ?? Date.now();
  const timezone = db.getProfileSettings(defaultTimezone).timezone;
  const entries = extractRawEntries(payload);

  let skippedNonTrack = 0;
  let skippedShort = 0;

  const validListens: Array<{
    listenedAt: number;
    listenedDate: string;
    trackName: string;
    artistName: string;
    albumName: string | null;
    durationMs: number | null;
    recordingMbid: string | null;
    releaseMbid: string | null;
    artistMbid: string | null;
    source: "spotify_import";
  }> = [];

  for (const entry of entries) {
    if (!entry || typeof entry !== "object") {
      skippedNonTrack += 1;
      continue;
    }

    const trackName =
      typeof entry.master_metadata_track_name === "string"
        ? entry.master_metadata_track_name.trim()
        : "";
    const artistName =
      typeof entry.master_metadata_album_artist_name === "string"
        ? entry.master_metadata_album_artist_name.trim()
        : "";

    if (!trackName || !artistName) {
      skippedNonTrack += 1;
      continue;
    }

    const msPlayed =
      typeof entry.ms_played === "number" ? entry.ms_played : Number.NaN;
    if (!Number.isFinite(msPlayed) || msPlayed < MIN_PLAYED_MS) {
      skippedShort += 1;
      continue;
    }

    const listenedAt =
      typeof entry.ts === "string" ? Date.parse(entry.ts) : Number.NaN;
    if (!Number.isFinite(listenedAt) || listenedAt <= 0) {
      skippedNonTrack += 1;
      continue;
    }

    const albumName =
      typeof entry.master_metadata_album_album_name === "string" &&
      entry.master_metadata_album_album_name.trim()
        ? entry.master_metadata_album_album_name.trim()
        : null;

    validListens.push({
      listenedAt,
      listenedDate: formatDateInTimezone(listenedAt, timezone),
      trackName,
      artistName,
      albumName,
      durationMs: Math.round(msPlayed),
      recordingMbid: null,
      releaseMbid: null,
      artistMbid: null,
      source: "spotify_import",
    });
  }

  const { inserted, skippedDuplicates } = db.insertMusicListensBatch(
    validListens,
    120_000,
    now,
  );

  if (inserted > 0 && artwork) {
    const newestFirst = [...validListens].sort(
      (a, b) => b.listenedAt - a.listenedAt,
    );
    const seen = new Set<string>();
    for (const row of newestFirst) {
      if (seen.size >= 25) break;
      if (!row.albumName) continue;
      const key = `${row.artistName.toLowerCase()}::${row.albumName.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      artwork.enqueueLookup({
        artistName: row.artistName,
        albumName: row.albumName,
      });
    }
  }

  return {
    imported: inserted,
    skippedDuplicates,
    skippedShort,
    skippedNonTrack,
  };
}
