import { useState } from "react";
import { format } from "date-fns";
import { HugeiconsIcon } from "@hugeicons/react";
import { Calendar03Icon } from "@hugeicons/core-free-icons";
import { cn } from "@/lib/utils";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

function parseYmdDate(ymd: string): Date | undefined {
  const [y, m, d] = ymd.split("-").map(Number);
  if (!y || !m || !d) return undefined;
  return new Date(y, m - 1, d);
}

function formatYmdDate(date: Date): string {
  return format(date, "yyyy-MM-dd");
}

export function DatePicker({
  value,
  onChange,
  ariaLabel = "Select date",
  className,
}: {
  value: string;
  onChange: (nextYmd: string) => void;
  ariaLabel?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const selectedDate = parseYmdDate(value);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        type="button"
        aria-label={ariaLabel}
        className={cn(
          "flex min-h-[40px] w-full items-center gap-2 rounded-[var(--radius)] border border-input bg-card px-3 text-left text-sm text-foreground transition-colors hover:bg-secondary/40 focus-visible:border-ring focus-visible:outline-2 focus-visible:outline-ring/25 cursor-pointer",
          className,
        )}
      >
        <HugeiconsIcon
          icon={Calendar03Icon}
          size={16}
          className="shrink-0 text-muted-foreground"
        />
        <span className="truncate tabular-nums">
          {selectedDate ? format(selectedDate, "d MMM yyyy") : "Pick a date"}
        </span>
      </PopoverTrigger>
      <PopoverContent align="start" sideOffset={6} className="w-auto p-0">
        <Calendar
          mode="single"
          defaultMonth={selectedDate ?? new Date()}
          selected={selectedDate}
          onSelect={(date) => {
            if (date) {
              onChange(formatYmdDate(date));
              setOpen(false);
            }
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
