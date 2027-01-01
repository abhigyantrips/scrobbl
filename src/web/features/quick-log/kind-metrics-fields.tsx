import type { MediaKind } from "../../../shared/types";
import { formatDuration } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { NumberStepper } from "./number-stepper";
import {
  BOOK_PAGE_QUICK_CHIPS,
  EPISODE_QUICK_CHIPS,
  GAME_QUICK_CHIPS,
  type BaselinePrompt,
  type EpisodeQuickChip,
} from "./types";

export function KindMetricsFields({
  kind,
  runtimeMinutes,
  pageCount,
  movieMode,
  setMovieMode,
  movieHours,
  setMovieHours,
  movieMins,
  setMovieMins,
  moviePercent,
  setMoviePercent,
  moviePreviewPercent,
  season,
  setSeason,
  epStart,
  onEpStartChange,
  epEnd,
  setEpEnd,
  onEpisodeQuickChip,
  baselinePrompt,
  baselineBeforeStart,
  setBaselineBeforeStart,
  manualBaselineEpisodes,
  setManualBaselineEpisodes,
  gameHours,
  setGameHours,
  gameMins,
  setGameMins,
  bookMode,
  setBookMode,
  pageStart,
  setPageStart,
  pageEnd,
  setPageEnd,
  pagesRead,
  setPagesRead,
  bookPercent,
  setBookPercent,
  bookRangePreview,
  onBookRangeQuickAdd,
  onBookPagesQuickAdd,
}: {
  kind: MediaKind;
  runtimeMinutes: number | null;
  pageCount: number | null;
  movieMode: "full" | "partial";
  setMovieMode: (next: "full" | "partial") => void;
  movieHours: string;
  setMovieHours: (next: string) => void;
  movieMins: string;
  setMovieMins: (next: string) => void;
  moviePercent: string;
  setMoviePercent: (next: string) => void;
  moviePreviewPercent: number | null;
  season: string;
  setSeason: (next: string) => void;
  epStart: string;
  onEpStartChange: (next: string) => void;
  epEnd: string;
  setEpEnd: (next: string) => void;
  onEpisodeQuickChip: (chip: EpisodeQuickChip) => void;
  baselinePrompt: BaselinePrompt | null;
  baselineBeforeStart: boolean;
  setBaselineBeforeStart: (next: boolean) => void;
  manualBaselineEpisodes: string;
  setManualBaselineEpisodes: (next: string) => void;
  gameHours: string;
  setGameHours: (next: string) => void;
  gameMins: string;
  setGameMins: (next: string) => void;
  bookMode: "range" | "pages" | "percent";
  setBookMode: (next: "range" | "pages" | "percent") => void;
  pageStart: string;
  setPageStart: (next: string) => void;
  pageEnd: string;
  setPageEnd: (next: string) => void;
  pagesRead: string;
  setPagesRead: (next: string) => void;
  bookPercent: string;
  setBookPercent: (next: string) => void;
  bookRangePreview: { read: number; pct: number | null } | null;
  onBookRangeQuickAdd: (delta: number) => void;
  onBookPagesQuickAdd: (delta: number) => void;
}) {
  if (kind === "movie") {
    return (
      <div className="space-y-3">
        <Tabs
          value={movieMode}
          onValueChange={(next) => {
            if (next === "full" || next === "partial") {
              setMovieMode(next);
            }
          }}
        >
          <TabsList>
            <TabsTrigger value="full">Finished (100%)</TabsTrigger>
            <TabsTrigger value="partial">Partial Watch</TabsTrigger>
          </TabsList>
        </Tabs>

        {movieMode === "partial" ? (
          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <label className="block text-sm text-muted-foreground">
                Hours
              </label>
              <Input
                type="number"
                min={0}
                max={24}
                value={movieHours}
                onChange={(e) => setMovieHours(e.target.value)}
                placeholder="1"
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-sm text-muted-foreground">
                Minutes
              </label>
              <Input
                type="number"
                min={0}
                max={59}
                value={movieMins}
                onChange={(e) => setMovieMins(e.target.value)}
                placeholder="15"
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-sm text-muted-foreground">
                % (optional)
              </label>
              <Input
                type="number"
                min={1}
                max={100}
                step="0.5"
                value={moviePercent}
                onChange={(e) => setMoviePercent(e.target.value)}
                placeholder={
                  moviePreviewPercent != null
                    ? `${moviePreviewPercent}%`
                    : "50"
                }
              />
            </div>
            {moviePreviewPercent != null && runtimeMinutes != null ? (
              <p className="col-span-3 text-sm text-muted-foreground tabular-nums">
                Auto-calculated progress:{" "}
                <span className="font-medium text-foreground">
                  {moviePreviewPercent}%
                </span>{" "}
                of {formatDuration(runtimeMinutes)} runtime
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    );
  }

  if (kind === "tv") {
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {EPISODE_QUICK_CHIPS.map((chip) => (
            <Button
              key={chip.label}
              size="sm"
              variant="outline"
              onClick={() => onEpisodeQuickChip(chip)}
            >
              {chip.label}
            </Button>
          ))}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <div className="col-span-2 sm:col-span-1 space-y-1.5">
            <label className="block text-sm text-muted-foreground">
              Season
            </label>
            <NumberStepper
              value={season}
              onChange={setSeason}
              min={0}
              ariaLabel="season"
            />
          </div>
          <div className="space-y-1.5">
            <label className="block text-sm text-muted-foreground">
              Ep from
            </label>
            <NumberStepper
              value={epStart}
              onChange={onEpStartChange}
              min={1}
              ariaLabel="starting episode"
            />
          </div>
          <div className="space-y-1.5">
            <label className="block text-sm text-muted-foreground">Ep to</label>
            <NumberStepper
              value={epEnd}
              onChange={setEpEnd}
              min={Number(epStart) || 1}
              ariaLabel="ending episode"
            />
          </div>
        </div>

        {baselinePrompt ? (
          <div className="rounded-[var(--radius)] border border-border bg-background px-3.5 py-3 space-y-2.5">
            <label className="flex items-start gap-3 cursor-pointer select-none">
              <Checkbox
                checked={baselineBeforeStart}
                onCheckedChange={(checked) =>
                  setBaselineBeforeStart(Boolean(checked))
                }
                className="mt-0.5"
              />
              <span className="space-y-0.5">
                <span className="block text-sm font-medium text-foreground">
                  {baselinePrompt.label}
                </span>
                <span className="block text-sm text-muted-foreground">
                  Saved as your lifetime baseline — won&apos;t add fake entries
                  to today&apos;s diary or activity chart.
                </span>
              </span>
            </label>
            {baselineBeforeStart && baselinePrompt.needsManualCount ? (
              <div className="pl-7 space-y-1.5">
                <label className="block text-sm text-muted-foreground">
                  Prior episodes count (optional)
                </label>
                <Input
                  type="number"
                  min={1}
                  value={manualBaselineEpisodes}
                  onChange={(e) => setManualBaselineEpisodes(e.target.value)}
                  placeholder="e.g. 12"
                />
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    );
  }

  if (kind === "anime") {
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {EPISODE_QUICK_CHIPS.map((chip) => (
            <Button
              key={chip.label}
              size="sm"
              variant="outline"
              onClick={() => onEpisodeQuickChip(chip)}
            >
              {chip.label}
            </Button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="block text-sm text-muted-foreground">
              Ep from
            </label>
            <NumberStepper
              value={epStart}
              onChange={onEpStartChange}
              min={1}
              ariaLabel="starting episode"
            />
          </div>
          <div className="space-y-1.5">
            <label className="block text-sm text-muted-foreground">Ep to</label>
            <NumberStepper
              value={epEnd}
              onChange={setEpEnd}
              min={Number(epStart) || 1}
              ariaLabel="ending episode"
            />
          </div>
        </div>

        {baselinePrompt ? (
          <div className="rounded-[var(--radius)] border border-border bg-background px-3.5 py-3">
            <label className="flex items-start gap-3 cursor-pointer select-none">
              <Checkbox
                checked={baselineBeforeStart}
                onCheckedChange={(checked) =>
                  setBaselineBeforeStart(Boolean(checked))
                }
                className="mt-0.5"
              />
              <span className="space-y-0.5">
                <span className="block text-sm font-medium text-foreground">
                  {baselinePrompt.label}
                </span>
                <span className="block text-sm text-muted-foreground">
                  Saved as your lifetime baseline — won&apos;t add fake entries
                  to today&apos;s diary or activity chart.
                </span>
              </span>
            </label>
          </div>
        ) : null}
      </div>
    );
  }

  if (kind === "game") {
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {GAME_QUICK_CHIPS.map((chip) => (
            <Button
              key={chip.label}
              size="sm"
              variant="outline"
              onClick={() => {
                setGameHours(String(Math.floor(chip.minutes / 60)));
                setGameMins(String(chip.minutes % 60));
              }}
            >
              {chip.label}
            </Button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="block text-sm text-muted-foreground">Hours</label>
            <Input
              type="number"
              min={0}
              max={100}
              value={gameHours}
              onChange={(e) => setGameHours(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <label className="block text-sm text-muted-foreground">
              Minutes
            </label>
            <Input
              type="number"
              min={0}
              max={59}
              value={gameMins}
              onChange={(e) => setGameMins(e.target.value)}
            />
          </div>
        </div>
      </div>
    );
  }

  // book
  return (
    <div className="space-y-3">
      <Tabs
        value={bookMode}
        onValueChange={(next) => {
          if (next === "range" || next === "pages" || next === "percent") {
            setBookMode(next);
          }
        }}
      >
        <TabsList>
          <TabsTrigger value="range">Page Range</TabsTrigger>
          <TabsTrigger value="pages">Pages Read</TabsTrigger>
          <TabsTrigger value="percent">%</TabsTrigger>
        </TabsList>
      </Tabs>

      {bookMode === "range" ? (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {BOOK_PAGE_QUICK_CHIPS.map((delta) => (
              <Button
                key={delta}
                size="sm"
                variant="outline"
                onClick={() => onBookRangeQuickAdd(delta)}
              >
                +{delta}p
              </Button>
            ))}
            {pageCount && pageCount > 0 ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setPageEnd(String(pageCount))}
              >
                Finish (p. {pageCount})
              </Button>
            ) : null}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="block text-sm text-muted-foreground">
                From page
              </label>
              <NumberStepper
                value={pageStart}
                onChange={setPageStart}
                min={1}
                max={pageCount ?? undefined}
                ariaLabel="starting page"
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-sm text-muted-foreground">
                To page
              </label>
              <NumberStepper
                value={pageEnd}
                onChange={setPageEnd}
                min={Number(pageStart) || 1}
                max={pageCount ?? undefined}
                placeholder={
                  pageStart ? String(Number(pageStart) + 30) : "48"
                }
                ariaLabel="ending page"
              />
            </div>
          </div>
          {bookRangePreview ? (
            <p className="text-sm text-muted-foreground tabular-nums">
              {bookRangePreview.read} pages
              {bookRangePreview.pct != null
                ? ` · ${bookRangePreview.pct}% of ${pageCount}p`
                : ""}
            </p>
          ) : null}
        </div>
      ) : bookMode === "pages" ? (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {BOOK_PAGE_QUICK_CHIPS.map((delta) => (
              <Button
                key={delta}
                size="sm"
                variant="outline"
                onClick={() => onBookPagesQuickAdd(delta)}
              >
                +{delta}p
              </Button>
            ))}
          </div>
          <div className="space-y-1.5">
            <label className="block text-sm text-muted-foreground">
              Pages read
            </label>
            <NumberStepper
              value={pagesRead}
              onChange={setPagesRead}
              min={1}
              max={pageCount ?? undefined}
              placeholder="48"
              ariaLabel="pages read"
            />
          </div>
        </div>
      ) : (
        <div className="space-y-1.5">
          <label className="block text-sm text-muted-foreground">
            Progress %
          </label>
          <Input
            type="number"
            min={1}
            max={100}
            step="0.5"
            value={bookPercent}
            onChange={(e) => setBookPercent(e.target.value)}
            placeholder="45"
          />
        </div>
      )}
    </div>
  );
}
