import { HugeiconsIcon } from "@hugeicons/react";
import {
  Add01Icon,
  Edit02Icon,
  StarIcon,
  ViewIcon,
  ViewOffIcon,
} from "@hugeicons/core-free-icons";
import type { ItemDetailResponse } from "../../../shared/types";
import {
  formatDuration,
  MEDIA_KIND_COLORS,
  MEDIA_KIND_SINGULAR,
} from "@/lib/format";
import { MediaPoster } from "@/components/media-poster";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export function ItemHero({
  data,
  onLogAnother,
  onEditMetadata,
  onToggleIgnore,
  togglingIgnore,
}: {
  data: ItemDetailResponse;
  onLogAnother: () => void;
  onEditMetadata: () => void;
  onToggleIgnore: () => void;
  togglingIgnore: boolean;
}) {
  const { item, totals, storeLifetime, episodeLifetime } = data;

  const headlineMetric = (() => {
    switch (item.kind) {
      case "game":
        return `${formatDuration(totals.totalMinutes)} logged across ${totals.logCount} ${totals.logCount === 1 ? "Session" : "Sessions"}`;
      case "movie":
        return `${totals.logCount} ${totals.logCount === 1 ? "log" : "logs"}${totals.totalMinutes > 0 ? ` · ${formatDuration(totals.totalMinutes)} watched` : ""}`;
      case "tv":
      case "anime":
        return `${totals.totalEpisodes} ${totals.totalEpisodes === 1 ? "Episode" : "Episodes"} logged across ${totals.logCount} ${totals.logCount === 1 ? "entry" : "entries"}${totals.totalMinutes > 0 ? ` · ${formatDuration(totals.totalMinutes)} watched` : ""}`;
      case "book":
        return `${totals.totalPages.toLocaleString()} pages logged across ${totals.logCount} ${totals.logCount === 1 ? "Session" : "Sessions"}`;
    }
  })();

  return (
    <Card className="[--card-spacing:24px]">
      <div className="flex flex-col sm:flex-row gap-6">
        <MediaPoster
          src={item.posterUrl}
          alt={item.title}
          kind={item.kind}
          size="lg"
        />

        <div className="min-w-0 flex-1 space-y-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge className={MEDIA_KIND_COLORS[item.kind].badge}>
                {MEDIA_KIND_SINGULAR[item.kind]}
              </Badge>
              {item.ignored ? (
                <Badge variant="secondary">
                  <HugeiconsIcon icon={ViewOffIcon} size={13} />
                  Ignored
                </Badge>
              ) : null}
              {item.year ? (
                <span className="text-sm text-muted-foreground tabular-nums">
                  {item.year}
                </span>
              ) : null}
              {item.runtimeMinutes ? (
                <span className="text-sm text-muted-foreground tabular-nums">
                  ·{" "}
                  {item.kind === "anime" || item.kind === "tv"
                    ? `${formatDuration(item.runtimeMinutes)} / Episode`
                    : formatDuration(item.runtimeMinutes)}
                </span>
              ) : null}
              {item.pageCount ? (
                <span className="text-sm text-muted-foreground tabular-nums">
                  · {item.pageCount} pages
                </span>
              ) : null}
            </div>

            <h1>{item.title}</h1>
            {item.subtitle ? (
              <p className="text-sm text-muted-foreground">{item.subtitle}</p>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 text-sm">
            <span className="font-medium text-foreground tabular-nums">
              {headlineMetric}
            </span>
            {totals.averageRating != null ? (
              <Badge
                variant="outline"
                className="text-amber-600 dark:text-amber-400"
              >
                <HugeiconsIcon icon={StarIcon} size={13} />
                {totals.averageRating} avg
              </Badge>
            ) : null}
          </div>

          {storeLifetime.length > 0 || episodeLifetime ? (
            <div className="flex flex-wrap gap-2">
              {storeLifetime.map((ref) => (
                <Badge
                  key={`${ref.platform}-${ref.externalGameId}`}
                  variant="secondary"
                >
                  {ref.platform === "steam" ? "Steam" : "Epic"} lifetime:{" "}
                  {formatDuration(ref.playtimeMinutes)}
                </Badge>
              ))}
              {episodeLifetime?.totalEpisodes != null ? (
                <Badge variant="secondary">
                  Lifetime: {episodeLifetime.totalEpisodes.toLocaleString()}{" "}
                  {episodeLifetime.totalEpisodes === 1 ? "Episode" : "Episodes"}
                  {episodeLifetime.estimatedMinutes != null
                    ? ` (~${formatDuration(episodeLifetime.estimatedMinutes)})`
                    : ""}
                </Badge>
              ) : null}
              {episodeLifetime ? (
                <Badge variant="outline">
                  {item.kind === "tv" &&
                  episodeLifetime.baselineSeason != null &&
                  episodeLifetime.baselineEpisode != null
                    ? `Baseline: before S${String(episodeLifetime.baselineSeason).padStart(2, "0")} E${String(episodeLifetime.baselineEpisode + 1).padStart(2, "0")}${episodeLifetime.baselineEpisodes != null ? ` (${episodeLifetime.baselineEpisodes.toLocaleString()} Episodes)` : ""}`
                    : episodeLifetime.baselineEpisodes != null
                      ? item.kind === "anime"
                        ? `Baseline: Ep 1–${episodeLifetime.baselineEpisodes.toLocaleString()}`
                        : `Baseline: ${episodeLifetime.baselineEpisodes.toLocaleString()} prior Episodes`
                      : "Baseline set"}
                </Badge>
              ) : null}
            </div>
          ) : null}

          <div className="flex flex-wrap gap-2.5 pt-1">
            <Button variant="default" onClick={onLogAnother}>
              <HugeiconsIcon icon={Add01Icon} size={16} />
              Log Another
            </Button>
            <Button variant="outline" onClick={onEditMetadata}>
              <HugeiconsIcon icon={Edit02Icon} size={15} />
              Edit Metadata
            </Button>
            <Button
              variant="outline"
              disabled={togglingIgnore}
              onClick={onToggleIgnore}
            >
              <HugeiconsIcon
                icon={item.ignored ? ViewIcon : ViewOffIcon}
                size={15}
              />
              {togglingIgnore ? "Saving…" : item.ignored ? "Un-Ignore" : "Ignore"}
            </Button>
          </div>
        </div>
      </div>
    </Card>
  );
}
