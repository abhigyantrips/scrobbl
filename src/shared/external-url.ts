import type {
  GameSyncPlatform,
  MediaKind,
  MediaProvider,
} from "./types.js";

function normalizeHttpUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (!trimmed.startsWith("https://") && !trimmed.startsWith("http://")) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    return trimmed;
  } catch {
    return null;
  }
}

function extractNumericSteamAppId(
  externalId: string,
  metadata?: Record<string, unknown> | null,
): string | null {
  const fromExternal = externalId.trim().match(/^steam:(\d+)$/);
  if (fromExternal?.[1]) return fromExternal[1];

  const metaVal = metadata?.steamAppId;
  if (typeof metaVal === "number" && Number.isInteger(metaVal) && metaVal > 0) {
    return String(metaVal);
  }
  if (typeof metaVal === "string" && /^\d+$/.test(metaVal.trim())) {
    return metaVal.trim();
  }
  return null;
}

export function resolveCanonicalExternalUrl(item: {
  kind: MediaKind;
  provider: MediaProvider;
  externalId: string;
  metadata?: Record<string, unknown> | null;
}): string | null {
  const explicitUrl = normalizeHttpUrl(item.metadata?.url);
  if (explicitUrl) return explicitUrl;

  if (item.provider === "igdb") {
    const slug =
      typeof item.metadata?.slug === "string" ? item.metadata.slug.trim() : "";
    if (slug) {
      return `https://www.igdb.com/games/${encodeURIComponent(slug)}`;
    }
  }

  const externalId = item.externalId.trim();

  if (item.provider === "tmdb" && /^\d+$/.test(externalId)) {
    if (item.kind === "movie") {
      return `https://www.themoviedb.org/movie/${externalId}`;
    }
    if (item.kind === "tv") {
      return `https://www.themoviedb.org/tv/${externalId}`;
    }
  }

  if (item.provider === "anilist" && /^\d+$/.test(externalId)) {
    return `https://anilist.co/anime/${externalId}`;
  }

  if (item.provider === "openlibrary" && externalId) {
    return externalId.startsWith("/")
      ? `https://openlibrary.org${externalId}`
      : `https://openlibrary.org/${externalId}`;
  }

  if (item.kind === "game") {
    const steamAppId = extractNumericSteamAppId(externalId, item.metadata);
    if (steamAppId) {
      return `https://store.steampowered.com/app/${steamAppId}`;
    }
  }

  return null;
}

export function resolveGameNowPlayingExternalUrl(input: {
  platform: GameSyncPlatform;
  externalGameId: string | null;
  linkedItem?: { externalUrl: string | null } | null;
}): string | null {
  if (input.linkedItem?.externalUrl) {
    return input.linkedItem.externalUrl;
  }
  if (
    input.platform === "steam" &&
    input.externalGameId &&
    /^\d+$/.test(input.externalGameId.trim())
  ) {
    return `https://store.steampowered.com/app/${input.externalGameId.trim()}`;
  }
  return null;
}
