import { TIME_RANGES, type TimeRange } from "../../shared/types";
import { TIME_RANGE_LABELS } from "@/lib/format";
import { Tabs, TabsList, TabsTrigger } from "./ui/tabs";

export function RangeSwitcher({
  value,
  onChange,
}: {
  value: TimeRange;
  onChange: (next: TimeRange) => void;
}) {
  return (
    <Tabs
      value={value}
      onValueChange={(next) => {
        if (next) onChange(next as TimeRange);
      }}
    >
      <TabsList aria-label="Time range">
        {TIME_RANGES.map((range) => (
          <TabsTrigger key={range} value={range} className="tabular-nums">
            {TIME_RANGE_LABELS[range]}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
