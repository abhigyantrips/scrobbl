import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { RATING_PILLS } from "./types";

export function ExtrasSection({
  showExtras,
  onToggleExtras,
  rating,
  setRating,
  tags,
  setTags,
  tagInput,
  setTagInput,
  tagSuggestions,
  onAddTag,
  note,
  setNote,
  canSubmit,
}: {
  showExtras: boolean;
  onToggleExtras: () => void;
  rating: string;
  setRating: (next: string) => void;
  tags: string[];
  setTags: (next: string[]) => void;
  tagInput: string;
  setTagInput: (next: string) => void;
  tagSuggestions: string[];
  onAddTag: (raw: string) => void;
  note: string;
  setNote: (next: string) => void;
  canSubmit: boolean;
}) {
  return (
    <div className="border-t border-border pt-4">
      <button
        type="button"
        onClick={onToggleExtras}
        className="text-sm font-medium text-muted-foreground hover:text-foreground cursor-pointer"
      >
        {showExtras
          ? "− Hide Rating, Tags & Note"
          : "+ Add Rating, Tags or Note (Optional)"}
      </button>

      {showExtras ? (
        <div className="mt-4 space-y-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-sm text-muted-foreground">Rating</label>
              <div className="flex items-center gap-1.5">
                {rating ? (
                  <>
                    <button
                      type="button"
                      disabled={Number(rating) <= 0.5}
                      onClick={() => {
                        const next = Math.max(
                          0.5,
                          Math.round((Number(rating) - 0.5) * 2) / 2,
                        );
                        setRating(String(next));
                      }}
                      aria-label="Decrease rating by 0.5"
                      className="inline-flex h-6 items-center justify-center rounded border border-border bg-secondary px-1.5 text-xs font-medium text-secondary-foreground transition-colors hover:bg-[var(--control-hover)] disabled:opacity-40 cursor-pointer tabular-nums"
                    >
                      −0.5
                    </button>
                    <span className="min-w-14 text-center text-sm font-medium text-foreground tabular-nums">
                      {rating} / 10
                    </span>
                    <button
                      type="button"
                      disabled={Number(rating) >= 10}
                      onClick={() => {
                        const next = Math.min(
                          10,
                          Math.round((Number(rating) + 0.5) * 2) / 2,
                        );
                        setRating(String(next));
                      }}
                      aria-label="Increase rating by 0.5"
                      className="inline-flex h-6 items-center justify-center rounded border border-border bg-secondary px-1.5 text-xs font-medium text-secondary-foreground transition-colors hover:bg-[var(--control-hover)] disabled:opacity-40 cursor-pointer tabular-nums"
                    >
                      +0.5
                    </button>
                    <button
                      type="button"
                      onClick={() => setRating("")}
                      className="ml-1 text-xs text-muted-foreground hover:text-foreground underline underline-offset-2 cursor-pointer"
                    >
                      Clear
                    </button>
                  </>
                ) : (
                  <span className="text-xs text-muted-foreground">Unrated</span>
                )}
              </div>
            </div>
            <div
              role="radiogroup"
              aria-label="Rating out of 10"
              className="grid grid-cols-5 sm:grid-cols-10 gap-1.5"
            >
              {RATING_PILLS.map((val) => {
                const numericRating = rating ? Number(rating) : null;
                const isExact = numericRating === val;
                const isHalfAbove =
                  numericRating != null && numericRating === val + 0.5;
                const isHalfZero = val === 1 && numericRating === 0.5;
                const isHighlighted = isExact || isHalfAbove || isHalfZero;
                return (
                  <button
                    key={val}
                    type="button"
                    role="radio"
                    aria-checked={isExact}
                    onClick={() => setRating(isExact ? "" : String(val))}
                    className={cn(
                      "h-9 rounded-[var(--radius)] border text-sm font-medium tabular-nums transition-colors cursor-pointer",
                      isHighlighted
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-transparent bg-secondary text-secondary-foreground hover:bg-[var(--control-hover)]",
                    )}
                  >
                    {isHalfAbove ? `${val}.5` : isHalfZero ? "0.5" : val}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-sm text-muted-foreground">Tags</label>
            <div className="flex gap-2">
              <Input
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === ",") {
                    e.preventDefault();
                    onAddTag(tagInput);
                  }
                }}
                placeholder="rewatch, co-op…"
                className="flex-1"
              />
              <Button variant="outline" onClick={() => onAddTag(tagInput)}>
                Add
              </Button>
            </div>
          </div>

          {tags.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {tags.map((tag) => (
                <Badge key={tag} variant="secondary" className="pr-1.5">
                  #{tag}
                  <button
                    type="button"
                    onClick={() => setTags(tags.filter((t) => t !== tag))}
                    className="ml-0.5 rounded hover:bg-card p-0.5 cursor-pointer"
                    aria-label={`Remove tag ${tag}`}
                  >
                    <HugeiconsIcon icon={Cancel01Icon} size={13} />
                  </button>
                </Badge>
              ))}
            </div>
          ) : null}

          {tagSuggestions.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {tagSuggestions.slice(0, 8).map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => onAddTag(tag)}
                  className="rounded-md border border-dashed border-border px-2.5 py-1 text-sm text-muted-foreground hover:text-foreground hover:border-foreground/40 cursor-pointer"
                >
                  + {tag}
                </button>
              ))}
            </div>
          ) : null}

          <div className="space-y-1.5">
            <label className="block text-sm text-muted-foreground">
              Diary note
            </label>
            <Textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                  e.preventDefault();
                  if (canSubmit) {
                    e.currentTarget.form?.requestSubmit();
                  }
                }
              }}
              placeholder="Quick thoughts…"
              rows={2}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}
