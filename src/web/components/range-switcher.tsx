import { HugeiconsIcon } from "@hugeicons/react";
import { Loading03Icon } from "@hugeicons/core-free-icons";
import { TIME_RANGES, type TimeRange } from "../../shared/types";
import { TIME_RANGE_LABELS } from "@/lib/format";
import { Tabs, TabsList, TabsTrigger } from "./ui/tabs";

export function RangeSwitcher({
  value,
  onChange,
  loading = false,
}: {
  value: TimeRange;
  onChange: (next: TimeRange) => void;
  loading?: boolean;
}) {
  return (
    <Tabs
      value={value}
      onValueChange={(next) => {
        if (next) onChange(next as TimeRange);
      }}
    >
      <TabsList aria-label="Time range" aria-busy={loading || undefined}>
        {TIME_RANGES.map((range) => {
          const isSpinning = loading && range === value;
          return (
            <TabsTrigger
              key={range}
              value={range}
              className="relative tabular-nums"
            >
              <span className={isSpinning ? "invisible" : undefined}>
                {TIME_RANGE_LABELS[range]}
              </span>
              {isSpinning ? (
                <span
                  aria-label={`Loading ${TIME_RANGE_LABELS[range]}`}
                  className="absolute inset-0 flex items-center justify-center"
                >
                  <HugeiconsIcon
                    icon={Loading03Icon}
                    size={15}
                    className="spin"
                  />
                </span>
              ) : null}
            </TabsTrigger>
          );
        })}
      </TabsList>
    </Tabs>
  );
}
