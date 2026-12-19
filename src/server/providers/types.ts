import type { MediaKind, MediaProvider } from "../../shared/types.js";

export type FetchLike = typeof fetch;

export type ProviderMediaCandidate = {
  kind: MediaKind;
  provider: Exclude<MediaProvider, "manual">;
  externalId: string;
  title: string;
  subtitle: string | null;
  year: number | null;
  posterUrl: string | null;
  runtimeMinutes: number | null;
  pageCount: number | null;
  episodeCount: number | null;
  metadata: Record<string, unknown> | null;
};

export function parseYear(dateStr: string | null | undefined): number | null {
  if (!dateStr || dateStr.length < 4) return null;
  const year = Number.parseInt(dateStr.slice(0, 4), 10);
  return Number.isFinite(year) && year >= 1400 && year <= 2200 ? year : null;
}

export async function fetchWithTimeout(
  fetchImpl: FetchLike,
  url: string,
  init: RequestInit = {},
  timeoutMs = 8000,
): Promise<Response> {
  const signal = init.signal ?? AbortSignal.timeout(timeoutMs);
  return fetchImpl(url, { ...init, signal });
}
