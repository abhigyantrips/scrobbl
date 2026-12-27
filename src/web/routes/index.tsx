import { createFileRoute } from "@tanstack/react-router";
import { TIME_RANGES, type TimeRange } from "../../shared/types";
import { OverviewPage } from "@/features/overview/overview-page";

export type OverviewSearch = {
  range?: TimeRange;
};

function isTimeRange(value: unknown): value is TimeRange {
  return typeof value === "string" && (TIME_RANGES as readonly string[]).includes(value);
}

export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>): OverviewSearch => ({
    range: isTimeRange(search.range) ? search.range : undefined,
  }),
  component: OverviewPage,
});
