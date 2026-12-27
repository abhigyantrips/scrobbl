import { createFileRoute } from "@tanstack/react-router";
import { TIME_RANGES, type TimeRange } from "../../shared/types";
import { MusicPage } from "@/features/music/music-page";

export type MusicSearch = {
  range?: TimeRange;
};

function isTimeRange(value: unknown): value is TimeRange {
  return typeof value === "string" && (TIME_RANGES as readonly string[]).includes(value);
}

export const Route = createFileRoute("/music")({
  validateSearch: (search: Record<string, unknown>): MusicSearch => ({
    range: isTimeRange(search.range) ? search.range : undefined,
  }),
  component: MusicPage,
});
