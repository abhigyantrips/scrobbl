import { Link } from "@tanstack/react-router";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Delete02Icon,
  Edit02Icon,
  StarIcon,
  ViewOffIcon,
} from "@hugeicons/core-free-icons";
import type {
  ConsumptionLogWithItem,
  DiaryDayGroup,
} from "../../shared/types";
import {
  formatDuration,
  formatLedgerDayHeading,
  formatLogUnit,
  formatSourceLabel,
  MEDIA_KIND_COLORS,
} from "@/lib/format";
import { cn } from "@/lib/utils";
import { MediaPoster } from "@/components/media-poster";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

function getContinuationSecondaryUnit(
  entry: ConsumptionLogWithItem,
): string | null {
  if (entry.kind === "game" || entry.kind === "movie") {
    return null;
  }
  if (entry.durationMinutes != null && entry.durationMinutes > 0) {
    return formatDuration(entry.durationMinutes);
  }
  return null;
}

export function groupLogsByDate(
  logs: readonly ConsumptionLogWithItem[],
): DiaryDayGroup[] {
  const map = new Map<string, DiaryDayGroup>();
  for (const entry of logs) {
    let group = map.get(entry.loggedDate);
    if (!group) {
      group = { date: entry.loggedDate, entries: [] };
      map.set(entry.loggedDate, group);
    }
    group.entries.push(entry);
  }
  return Array.from(map.values());
}

export type DiaryLedgerProps = {
  days: DiaryDayGroup[];
  variant?: "compact" | "full";
  onEdit?: (entry: ConsumptionLogWithItem) => void;
  onDelete?: (id: string) => void;
  confirmDeleteId?: string | null;
  onConfirmDeleteChange?: (id: string | null) => void;
  isDeleting?: boolean;
  onTagClick?: (tag: string) => void;
};

export function DiaryLedger({
  days,
  variant = "compact",
  onEdit,
  onDelete,
  confirmDeleteId = null,
  onConfirmDeleteChange,
  isDeleting = false,
  onTagClick,
}: DiaryLedgerProps) {
  const isFull = variant === "full";

  return (
    <div className="flex flex-col">
      {days.map((group) => (
        <section
          key={group.date}
          className="mt-3.5 first:mt-0"
          aria-label={formatLedgerDayHeading(group.date)}
        >
          {/* Left date + trailing hairline rule */}
          <div className="mb-1.5 flex items-center gap-2.5">
            <h3 className="shrink-0 text-[11px] font-semibold uppercase tracking-[0.04em] text-muted-foreground tabular-nums">
              {formatLedgerDayHeading(group.date)}
            </h3>
            <div className="h-px flex-1 bg-border/70" aria-hidden="true" />
          </div>

          <ul className="flex flex-col">
            {group.entries.map((entry, idx) => {
              const prev = idx > 0 ? group.entries[idx - 1] : null;
              const next =
                idx + 1 < group.entries.length ? group.entries[idx + 1] : null;
              const isCont = prev?.itemId === entry.itemId;
              const hasNextCont = next?.itemId === entry.itemId;

              const unitText = formatLogUnit(entry);
              const contSecondary = isCont
                ? getContinuationSecondaryUnit(entry)
                : null;
              const sourceLabel = isFull
                ? formatSourceLabel(entry.source)
                : null;
              const isConfirming = isFull && confirmDeleteId === entry.id;
              const hasExtras =
                isFull &&
                (Boolean(sourceLabel) ||
                  entry.tags.length > 0 ||
                  Boolean(entry.note));

              return (
                <li
                  key={entry.id}
                  className={cn(
                    "group relative rounded-md pl-2.5 pr-1.5 transition-colors hover:bg-secondary/60",
                    isCont ? "py-1" : "py-1.5",
                  )}
                >
                  {/* Subtle left kind accent bar */}
                  <span
                    aria-hidden="true"
                    className={cn(
                      "pointer-events-none absolute left-0 w-[2.5px] rounded-full",
                      MEDIA_KIND_COLORS[entry.kind].dot,
                      isCont
                        ? "top-0 bottom-1 opacity-35"
                        : "top-1.5 bottom-1.5 opacity-85",
                    )}
                  />

                  <div className="flex items-center gap-2.5 min-w-0">
                    {isCont ? (
                      <span
                        aria-hidden="true"
                        className="flex w-6 shrink-0 select-none justify-center text-xs leading-none text-muted-foreground/45"
                      >
                        {hasNextCont ? "│" : "└"}
                      </span>
                    ) : (
                      <Link
                        to="/item/$id"
                        params={{ id: entry.itemId }}
                        className="shrink-0"
                      >
                        <MediaPoster
                          src={entry.item.posterUrl}
                          alt={entry.item.title}
                          kind={entry.kind}
                          size="2xs"
                        />
                      </Link>
                    )}

                    {/* Main title or continuation unit */}
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      {isCont ? (
                        <span className="truncate text-sm text-muted-foreground tabular-nums">
                          {unitText}
                        </span>
                      ) : (
                        <Link
                          to="/item/$id"
                          params={{ id: entry.itemId }}
                          className="truncate text-sm font-medium text-foreground hover:underline"
                        >
                          {entry.item.title}
                        </Link>
                      )}

                      {!isCont && isFull && entry.item.ignored ? (
                        <Tooltip>
                          <TooltipTrigger
                            render={
                              <span
                                tabIndex={0}
                                aria-label="Ignored — hidden from public API"
                                className="inline-flex shrink-0 cursor-default items-center text-muted-foreground transition-colors hover:text-foreground"
                              />
                            }
                          >
                            <HugeiconsIcon icon={ViewOffIcon} size={14} />
                          </TooltipTrigger>
                          <TooltipContent>
                            Ignored — hidden from public API
                          </TooltipContent>
                        </Tooltip>
                      ) : null}

                      {entry.rating != null ? (
                        <span className="inline-flex shrink-0 items-center gap-0.5 text-xs font-medium text-amber-600 dark:text-amber-400 tabular-nums">
                          <HugeiconsIcon icon={StarIcon} size={12} />
                          {entry.rating}
                        </span>
                      ) : null}
                    </div>

                    {/* Right-aligned unit / duration + optional actions */}
                    <div className="flex shrink-0 items-center gap-2">
                      {isCont ? (
                        contSecondary ? (
                          <span className="font-mono text-xs text-muted-foreground tabular-nums">
                            {contSecondary}
                          </span>
                        ) : null
                      ) : (
                        <span className="font-mono text-xs text-foreground/80 tabular-nums">
                          {unitText}
                        </span>
                      )}

                      {isFull && (onEdit || onDelete) ? (
                        <div
                          className={cn(
                            "flex items-center gap-0.5 transition-opacity",
                            isConfirming
                              ? "opacity-100"
                              : "opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100",
                          )}
                        >
                          {onEdit ? (
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              className="h-7 w-7"
                              onClick={() => onEdit(entry)}
                              title="Edit entry"
                              aria-label="Edit entry"
                            >
                              <HugeiconsIcon icon={Edit02Icon} size={14} />
                            </Button>
                          ) : null}
                          {onDelete ? (
                            isConfirming ? (
                              <>
                                <Button
                                  size="xs"
                                  variant="destructive"
                                  disabled={isDeleting}
                                  onClick={() => onDelete(entry.id)}
                                >
                                  Delete
                                </Button>
                                <Button
                                  size="xs"
                                  variant="ghost"
                                  onClick={() => onConfirmDeleteChange?.(null)}
                                >
                                  Cancel
                                </Button>
                              </>
                            ) : (
                              <Button
                                size="icon-sm"
                                variant="ghost"
                                className="h-7 w-7"
                                onClick={() =>
                                  onConfirmDeleteChange?.(entry.id)
                                }
                                title="Delete entry"
                                aria-label="Delete entry"
                              >
                                <HugeiconsIcon icon={Delete02Icon} size={14} />
                              </Button>
                            )
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  </div>

                  {/* Full-mode secondary metadata: source, tags, and note */}
                  {hasExtras ? (
                    <div className="mt-1 space-y-1 pl-[34px]">
                      {sourceLabel || entry.tags.length > 0 ? (
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                          {sourceLabel ? (
                            <span className="rounded bg-secondary px-1.5 py-0.5 text-[11px] font-medium text-secondary-foreground">
                              {sourceLabel}
                            </span>
                          ) : null}
                          {entry.tags.map((t) => (
                            <button
                              key={t}
                              type="button"
                              onClick={() => onTagClick?.(t)}
                              className="cursor-pointer text-xs text-muted-foreground transition-colors hover:text-foreground"
                            >
                              #{t}
                            </button>
                          ))}
                        </div>
                      ) : null}
                      {entry.note ? (
                        <p className="text-xs leading-relaxed text-muted-foreground whitespace-pre-wrap">
                          {entry.note}
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
