import { useState } from "react";
import {
  format,
  isSameDay,
  isSameYear,
  startOfMonth,
  subDays,
  subMonths,
} from "date-fns";
import type { DateRange } from "react-day-picker";
import { HugeiconsIcon } from "@hugeicons/react";
import { Calendar03Icon, Cancel01Icon } from "@hugeicons/core-free-icons";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

export function formatDateRangeToYmd(date: Date): string {
  return format(date, "yyyy-MM-dd");
}

function formatRangeLabel(range: DateRange | undefined): string | null {
  if (!range?.from) return null;
  if (!range.to || isSameDay(range.from, range.to)) {
    return format(range.from, "d MMM yyyy");
  }
  if (isSameYear(range.from, range.to)) {
    return `${format(range.from, "d MMM")} – ${format(range.to, "d MMM yyyy")}`;
  }
  return `${format(range.from, "d MMM yyyy")} – ${format(range.to, "d MMM yyyy")}`;
}

export type DateRangePickerProps = {
  value: DateRange | undefined;
  onChange: (next: DateRange | undefined) => void;
  placeholder?: string;
  className?: string;
};

export function DateRangePicker({
  value,
  onChange,
  placeholder = "Filter by date or range",
  className,
}: DateRangePickerProps) {
  const [open, setOpen] = useState(false);
  const isMobile = useIsMobile();

  const label = formatRangeLabel(value);
  const hasValue = Boolean(value?.from);
  const today = new Date();
  const defaultMonth =
    value?.from ?? (isMobile ? today : subMonths(today, 1));

  const presets: Array<{ label: string; getRange: () => DateRange }> = [
    {
      label: "Today",
      getRange: () => {
        const now = new Date();
        return { from: now, to: now };
      },
    },
    {
      label: "Last 7 days",
      getRange: () => {
        const now = new Date();
        return { from: subDays(now, 6), to: now };
      },
    },
    {
      label: "Last 30 days",
      getRange: () => {
        const now = new Date();
        return { from: subDays(now, 29), to: now };
      },
    },
    {
      label: "This month",
      getRange: () => {
        const now = new Date();
        return { from: startOfMonth(now), to: now };
      },
    },
  ];

  return (
    <div
      className={cn(
        "relative flex min-h-[40px] w-full items-center rounded-[var(--radius)] border border-input bg-card transition-colors focus-within:border-ring focus-within:outline-2 focus-within:outline-ring/25",
        className,
      )}
    >
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          type="button"
          aria-label="Filter by date or date range"
          className={cn(
            "flex min-h-[38px] min-w-0 flex-1 items-center gap-2 rounded-[var(--radius)] px-3 text-left text-sm transition-colors hover:bg-secondary/40 focus-visible:outline-none",
            hasValue ? "pr-9 text-foreground" : "text-muted-foreground",
          )}
        >
          <HugeiconsIcon
            icon={Calendar03Icon}
            size={16}
            className="shrink-0 text-muted-foreground"
          />
          <span className="truncate tabular-nums">{label ?? placeholder}</span>
        </PopoverTrigger>

        <PopoverContent align="end" sideOffset={6} className="w-auto gap-0 p-0">
          {/* Quick presets */}
          <div className="flex flex-wrap items-center gap-1.5 border-b border-border px-3 py-2.5">
            {presets.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  onChange(preset.getRange());
                  setOpen(false);
                }}
                className="rounded-md bg-secondary px-2.5 py-1 text-xs font-medium text-secondary-foreground transition-colors hover:bg-[var(--control-hover)]"
              >
                {preset.label}
              </button>
            ))}
            {hasValue ? (
              <button
                type="button"
                onClick={() => {
                  onChange(undefined);
                  setOpen(false);
                }}
                className="ml-auto rounded-md border border-border px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
              >
                Clear
              </button>
            ) : null}
          </div>

          <Calendar
            mode="range"
            defaultMonth={defaultMonth}
            selected={value}
            onSelect={onChange}
            numberOfMonths={isMobile ? 1 : 2}
          />

          <div className="flex items-center justify-between gap-3 border-t border-border px-3 py-2 text-xs text-muted-foreground">
            <span className="truncate tabular-nums">
              {!value?.from
                ? "Pick a day, or click two dates for a range"
                : !value.to || isSameDay(value.from, value.to)
                  ? `Showing ${format(value.from, "d MMM yyyy")} — click another day for a range`
                  : `${format(value.from, "d MMM yyyy")} – ${format(value.to, "d MMM yyyy")}`}
            </span>
          </div>
        </PopoverContent>
      </Popover>

      {hasValue ? (
        <button
          type="button"
          onClick={() => onChange(undefined)}
          aria-label="Clear date filter"
          title="Clear date filter"
          className="absolute right-1.5 inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
        >
          <HugeiconsIcon icon={Cancel01Icon} size={14} />
        </button>
      ) : null}
    </div>
  );
}
