import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowRight01Icon,
  Delete02Icon,
  Edit02Icon,
  MoreHorizontalIcon,
  StarIcon,
  ViewOffIcon,
} from "@hugeicons/core-free-icons";
import type {
  ConsumptionLogWithItem,
  DiaryDayGroup,
} from "../../shared/types";
import {
  formatDiarySubEntry,
  groupDayEntriesByItem,
  summarizeDiaryItemGroup,
} from "@/lib/diary-grouping";
import {
  formatClockTime,
  formatLedgerDayHeading,
  formatSourceLabel,
  isDateOnlyTimestamp,
  MEDIA_KIND_COLORS,
} from "@/lib/format";
import { cn } from "@/lib/utils";
import { MediaPoster } from "@/components/media-poster";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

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
  onRequestDelete?: (entry: ConsumptionLogWithItem) => void;
  onTagClick?: (tag: string) => void;
};

type EntryActionsProps = {
  entry: ConsumptionLogWithItem;
  onEdit?: (entry: ConsumptionLogWithItem) => void;
  onRequestDelete?: (entry: ConsumptionLogWithItem) => void;
  compactButton?: boolean;
};

function EntryActions({
  entry,
  onEdit,
  onRequestDelete,
  compactButton = false,
}: EntryActionsProps) {
  const [open, setOpen] = useState(false);
  const btnClass = compactButton ? "h-6 w-6" : "h-7 w-7";

  return (
    <div className="flex w-7 shrink-0 items-center justify-end">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <Button
              size="icon-sm"
              variant="ghost"
              className={cn(
                btnClass,
                "text-muted-foreground opacity-75 sm:opacity-45 sm:group-hover/row:opacity-100 focus-visible:opacity-100 data-[popup-open]:opacity-100 transition-opacity",
              )}
              title="Entry actions"
              aria-label="Entry actions"
            />
          }
        >
          <HugeiconsIcon icon={MoreHorizontalIcon} size={15} />
        </PopoverTrigger>
        <PopoverContent align="end" className="w-40 p-1.5 gap-0.5">
          {onEdit ? (
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onEdit(entry);
              }}
              className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm text-foreground transition-colors hover:bg-secondary cursor-pointer"
            >
              <HugeiconsIcon
                icon={Edit02Icon}
                size={14}
                className="text-muted-foreground"
              />
              <span>Edit Entry</span>
            </button>
          ) : null}
          <Link
            to="/item/$id"
            params={{ id: entry.itemId }}
            onClick={() => setOpen(false)}
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm text-foreground transition-colors hover:bg-secondary hover:no-underline"
          >
            <HugeiconsIcon
              icon={ArrowRight01Icon}
              size={14}
              className="text-muted-foreground"
            />
            <span>View Title</span>
          </Link>
          {onRequestDelete ? (
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onRequestDelete(entry);
              }}
              className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm text-destructive transition-colors hover:bg-destructive/10 cursor-pointer"
            >
              <HugeiconsIcon icon={Delete02Icon} size={14} />
              <span>Delete Entry</span>
            </button>
          ) : null}
        </PopoverContent>
      </Popover>
    </div>
  );
}

function EntryExtras({
  entry,
  onTagClick,
  className,
}: {
  entry: ConsumptionLogWithItem;
  onTagClick?: (tag: string) => void;
  className?: string;
}) {
  if (entry.tags.length === 0 && !entry.note) {
    return null;
  }

  return (
    <div className={cn("space-y-1", className)}>
      {entry.tags.length > 0 ? (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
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
  );
}

function IgnoredIndicator() {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            tabIndex={0}
            aria-label="Ignored (Hidden from Public API)"
            className="inline-flex shrink-0 cursor-default items-center text-muted-foreground transition-colors hover:text-foreground"
          />
        }
      >
        <HugeiconsIcon icon={ViewOffIcon} size={14} />
      </TooltipTrigger>
      <TooltipContent>Ignored (Hidden from Public API)</TooltipContent>
    </Tooltip>
  );
}

function EntryClockTime({
  loggedAt,
  className,
}: {
  loggedAt: number;
  className?: string;
}) {
  if (!isDateOnlyTimestamp(loggedAt)) {
    return (
      <span className={cn("font-mono tabular-nums", className)}>
        {formatClockTime(loggedAt)}
      </span>
    );
  }

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            tabIndex={0}
            aria-label="As this entry was added later, it doesn't have a set time."
            className={cn("cursor-default font-mono tabular-nums", className)}
          />
        }
      >
        --:--
      </TooltipTrigger>
      <TooltipContent>
        As this entry was added later, it doesn&apos;t have a set time.
      </TooltipContent>
    </Tooltip>
  );
}

function RatingBadge({ rating }: { rating: number }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-0.5 text-xs font-medium text-amber-600 dark:text-amber-400 tabular-nums">
      <HugeiconsIcon icon={StarIcon} size={12} />
      {rating}
    </span>
  );
}

export function DiaryLedger({
  days,
  variant = "compact",
  onEdit,
  onRequestDelete,
  onTagClick,
}: DiaryLedgerProps) {
  const isFull = variant === "full";
  const hasActions = isFull && Boolean(onEdit || onRequestDelete);

  return (
    <div className="flex flex-col">
      {days.map((group) => {
        const itemGroups = groupDayEntriesByItem(group.entries);

        return (
          <section
            key={group.date}
            className="mt-4 first:mt-0"
            aria-label={formatLedgerDayHeading(group.date)}
          >
            {/* Left date + trailing hairline rule */}
            <div className="mb-1.5 flex items-center gap-2.5">
              <h3 className="shrink-0 text-[11px] font-semibold uppercase tracking-[0.04em] text-muted-foreground tabular-nums">
                {formatLedgerDayHeading(group.date)}
              </h3>
              <div className="h-px flex-1 bg-border/70" aria-hidden="true" />
            </div>

            <ul className="flex flex-col gap-1">
              {itemGroups.map((itemGroup) => {
                const summary = summarizeDiaryItemGroup(itemGroup);
                const isMulti = itemGroup.entries.length > 1;
                const kindDot = MEDIA_KIND_COLORS[itemGroup.kind].dot;

                if (!isMulti) {
                  const entry = itemGroup.entries[0];
                  const sourceLabel = isFull
                    ? formatSourceLabel(entry.source)
                    : null;

                  return (
                    <li
                      key={entry.id}
                      className="relative pl-2.5"
                    >
                      {/* Continuous left kind accent bar */}
                      <span
                        aria-hidden="true"
                        className={cn(
                          "pointer-events-none absolute left-0 top-1.5 bottom-1.5 w-[2.5px] rounded-full opacity-85",
                          kindDot,
                        )}
                      />

                      <div className="group/row rounded-md py-1.5 pl-1 -ml-1 pr-1.5 transition-colors hover:bg-secondary/60">
                        <div className="flex items-center gap-2.5 min-w-0">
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

                          <div className="flex min-w-0 flex-1 items-center gap-2">
                            <Link
                              to="/item/$id"
                              params={{ id: entry.itemId }}
                              className="truncate text-sm font-medium text-foreground hover:underline"
                            >
                              {entry.item.title}
                            </Link>

                            {summary.titleBadge ? (
                              <span className="shrink-0 rounded-[5px] bg-secondary px-1.5 py-px text-[11px] font-medium text-muted-foreground tabular-nums">
                                {summary.titleBadge}
                              </span>
                            ) : null}

                            {sourceLabel ? (
                              <span className="shrink-0 rounded-[5px] bg-secondary px-1.5 py-px text-[11px] font-medium text-muted-foreground">
                                {sourceLabel}
                              </span>
                            ) : null}

                            {isFull && entry.item.ignored ? (
                              <IgnoredIndicator />
                            ) : null}

                            {entry.rating != null ? (
                              <RatingBadge rating={entry.rating} />
                            ) : null}

                            <EntryClockTime
                              loggedAt={entry.loggedAt}
                              className="shrink-0 text-[11px] text-muted-foreground/70"
                            />
                          </div>

                          <div className="flex shrink-0 items-center gap-2">
                            {summary.cumulation ? (
                              <span className="font-mono text-xs font-medium text-foreground/90 tabular-nums">
                                {summary.cumulation}
                              </span>
                            ) : null}

                            {hasActions ? (
                              <EntryActions
                                entry={entry}
                                onEdit={onEdit}
                                onRequestDelete={onRequestDelete}
                              />
                            ) : null}
                          </div>
                        </div>

                        {isFull ? (
                          <EntryExtras
                            entry={entry}
                            onTagClick={onTagClick}
                            className="mt-1 pl-[34px]"
                          />
                        ) : null}
                      </div>
                    </li>
                  );
                }

                // Multi-entry group: top-level cumulation heading + all individual entries inside
                return (
                  <li
                    key={`${group.date}:${itemGroup.itemId}`}
                    className="relative pl-2.5"
                  >
                    {/* Single continuous left kind accent bar across the entire item group */}
                    <span
                      aria-hidden="true"
                      className={cn(
                        "pointer-events-none absolute left-0 top-1.5 bottom-1.5 w-[2.5px] rounded-full opacity-85",
                        kindDot,
                      )}
                    />

                    {/* Group heading: poster + title + episode/session badge + right cumulation */}
                    <div className="flex items-center gap-2.5 min-w-0 py-1.5 pr-1.5">
                      <Link
                        to="/item/$id"
                        params={{ id: itemGroup.itemId }}
                        className="shrink-0"
                      >
                        <MediaPoster
                          src={itemGroup.item.posterUrl}
                          alt={itemGroup.item.title}
                          kind={itemGroup.kind}
                          size="2xs"
                        />
                      </Link>

                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <Link
                          to="/item/$id"
                          params={{ id: itemGroup.itemId }}
                          className="truncate text-sm font-medium text-foreground hover:underline"
                        >
                          {itemGroup.item.title}
                        </Link>

                        {summary.titleBadge ? (
                          <span className="shrink-0 rounded-[5px] bg-secondary px-1.5 py-px text-[11px] font-medium text-muted-foreground tabular-nums">
                            {summary.titleBadge}
                          </span>
                        ) : null}

                        {isFull && itemGroup.item.ignored ? (
                          <IgnoredIndicator />
                        ) : null}
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        {summary.cumulation ? (
                          <span className="font-mono text-xs font-medium text-foreground/90 tabular-nums">
                            {summary.cumulation}
                          </span>
                        ) : null}

                        {hasActions ? (
                          <span
                            aria-hidden="true"
                            className="block w-7 shrink-0"
                          />
                        ) : null}
                      </div>
                    </div>

                    {/* Individual entries nested cleanly beneath the heading */}
                    <ul className="flex flex-col">
                      {itemGroup.entries.map((entry, idx) => {
                        const isLast = idx === itemGroup.entries.length - 1;
                        const subText = formatDiarySubEntry(entry);
                        const sourceLabel = isFull
                          ? formatSourceLabel(entry.source)
                          : null;

                        return (
                          <li
                            key={entry.id}
                            className="group/row flex items-stretch gap-2.5 rounded-md pl-1 -ml-1 pr-1.5 transition-colors hover:bg-secondary/60"
                          >
                            {/* Pure CSS tree connector aligned to the center of the 24px poster */}
                            <span
                              aria-hidden="true"
                              className="relative w-6 shrink-0"
                            >
                              {isLast ? (
                                <span
                                  className={cn(
                                    "pointer-events-none absolute left-[11px] top-0 w-[10px] rounded-bl-[5px] border-b border-l border-border",
                                    hasActions ? "h-[16px]" : "h-[15px]",
                                  )}
                                />
                              ) : (
                                <>
                                  <span className="pointer-events-none absolute left-[11px] top-0 bottom-0 w-px bg-border" />
                                  <span
                                    className={cn(
                                      "pointer-events-none absolute left-[11px] h-px w-[10px] bg-border",
                                      hasActions ? "top-[15px]" : "top-[14px]",
                                    )}
                                  />
                                </>
                              )}
                            </span>

                            <div className="min-w-0 flex-1 py-1">
                              <div className="flex items-center justify-between gap-2.5 min-w-0">
                                <div className="flex min-w-0 flex-1 items-center gap-1.5">
                                  <span className="truncate text-[13px] text-foreground/85 tabular-nums">
                                    {subText.primary}
                                  </span>

                                  {subText.secondary ? (
                                    <span className="shrink-0 font-mono text-[11.5px] text-muted-foreground/80 tabular-nums">
                                      · {subText.secondary}
                                    </span>
                                  ) : null}

                                  {entry.rating != null ? (
                                    <RatingBadge rating={entry.rating} />
                                  ) : null}

                                  {sourceLabel ? (
                                    <span className="shrink-0 rounded-[5px] bg-secondary px-1.5 py-px text-[11px] font-medium text-muted-foreground">
                                      {sourceLabel}
                                    </span>
                                  ) : null}
                                </div>

                                <div className="flex shrink-0 items-center gap-2">
                                  <EntryClockTime
                                    loggedAt={entry.loggedAt}
                                    className="text-[11.5px] text-muted-foreground/85"
                                  />

                                  {hasActions ? (
                                    <EntryActions
                                      entry={entry}
                                      onEdit={onEdit}
                                      onRequestDelete={onRequestDelete}
                                      compactButton
                                    />
                                  ) : null}
                                </div>
                              </div>

                              {isFull ? (
                                <EntryExtras
                                  entry={entry}
                                  onTagClick={onTagClick}
                                  className="mt-1"
                                />
                              ) : null}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
