import { TIME_RANGES, type TimeRange } from "../../shared/types";
import { TIME_RANGE_LABELS } from "@/lib/format";
import { cn } from "@/lib/utils";

export function RangeSwitcher({
  value,
  onChange,
}: {
  value: TimeRange;
  onChange: (next: TimeRange) => void;
}) {
  return (
    <div
      className="inline-flex items-center rounded-lg border bg-muted/50 p-0.5"
      role="tablist"
      aria-label="Time range"
    >
      {TIME_RANGES.map((range) => {
        const active = value === range;
        return (
          <button
            key={range}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(range)}
            className={cn(
              "rounded-md px-2.5 py-1 text-xs font-medium tabular-nums transition-colors cursor-pointer",
              active
                ? "bg-card text-foreground shadow-2xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {TIME_RANGE_LABELS[range]}
          </button>
        );
      })}
    </div>
  );
}
