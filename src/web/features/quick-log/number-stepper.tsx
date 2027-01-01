import { HugeiconsIcon } from "@hugeicons/react";
import { Add01Icon, Remove01Icon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function NumberStepper({
  value,
  onChange,
  min = 0,
  max,
  placeholder,
  ariaLabel,
}: {
  value: string;
  onChange: (next: string) => void;
  min?: number;
  max?: number;
  placeholder?: string;
  ariaLabel: string;
}) {
  const parsed = Number.parseInt(value, 10);
  const hasNumeric = Number.isFinite(parsed);
  const canDecrement = hasNumeric && parsed > min;
  const canIncrement = max == null || !hasNumeric || parsed < max;

  const step = (delta: number) => {
    const nextVal = hasNumeric
      ? parsed + delta
      : delta > 0
        ? Math.max(min, 1)
        : min;
    const clamped =
      max != null
        ? Math.min(max, Math.max(min, nextVal))
        : Math.max(min, nextVal);
    onChange(String(clamped));
  };

  return (
    <div className="flex items-center gap-1.5">
      <Button
        variant="outline"
        size="icon"
        onClick={() => step(-1)}
        disabled={!canDecrement}
        aria-label={`Decrease ${ariaLabel}`}
        className="stepper-button"
      >
        <HugeiconsIcon icon={Remove01Icon} size={15} />
      </Button>
      <Input
        type="number"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        className="stepper-input min-w-0 flex-1 text-center tabular-nums"
      />
      <Button
        variant="outline"
        size="icon"
        onClick={() => step(1)}
        disabled={!canIncrement}
        aria-label={`Increase ${ariaLabel}`}
        className="stepper-button"
      >
        <HugeiconsIcon icon={Add01Icon} size={15} />
      </Button>
    </div>
  );
}
