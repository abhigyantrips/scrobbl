import { createFileRoute } from "@tanstack/react-router";
import { TIME_RANGES, type TimeRange } from "../../shared/types";
import { MusicPage } from "@/features/music/music-page";

export type MusicSearch = {
  range?: TimeRange;
  q?: string;
  artist?: string;
  album?: string;
  track?: string;
};

function isTimeRange(value: unknown): value is TimeRange {
  return (
    typeof value === "string" &&
    (TIME_RANGES as readonly string[]).includes(value)
  );
}

function asNonEmpty(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export const Route = createFileRoute("/music")({
  validateSearch: (search: Record<string, unknown>): MusicSearch => ({
    range: isTimeRange(search.range) ? search.range : undefined,
    q: asNonEmpty(search.q),
    artist: asNonEmpty(search.artist),
    album: asNonEmpty(search.album),
    track: asNonEmpty(search.track),
  }),
  component: MusicPage,
});
