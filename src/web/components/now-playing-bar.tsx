import { HugeiconsIcon } from "@hugeicons/react";
import {
  GameController01Icon,
  MusicNote01Icon,
} from "@hugeicons/core-free-icons";
import { Link } from "@tanstack/react-router";
import type {
  GameNowPlayingInfo,
  MusicNowPlayingInfo,
} from "../../shared/types";
import { cn } from "@/lib/utils";
import { MediaPoster } from "./media-poster";

export function NowPlayingStrip({
  music,
  game,
  variant = "overview",
  className,
  onNavigate,
}: {
  music: MusicNowPlayingInfo | null;
  game: GameNowPlayingInfo | null;
  variant?: "overview" | "sidebar";
  className?: string;
  onNavigate?: () => void;
}) {
  if (!music && !game) return null;

  const isSidebar = variant === "sidebar";

  return (
    <div
      className={cn(
        isSidebar
          ? "flex flex-col gap-2.5"
          : "flex flex-wrap items-center gap-3.5",
        className,
      )}
    >
      {music ? (
        <Link
          to="/music"
          onClick={onNavigate}
          className={cn(
            "flex items-center border border-border bg-card hover:bg-secondary/40 transition-colors min-w-0 hover:no-underline",
            isSidebar
              ? "w-full gap-3 rounded-[var(--radius)] px-3 py-2.5"
              : "gap-3.5 rounded-[var(--panel-radius)] px-4 py-3 max-w-md",
          )}
        >
          <MediaPoster
            src={music.artUrl}
            alt={music.albumName || music.trackName}
            kind="music"
            size="sm"
            square
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-xs sm:text-sm font-medium text-indigo-600 dark:text-indigo-400">
              <span className="inline-block h-2 w-2 shrink-0 rounded-full bg-indigo-500 animate-pulse" />
              <HugeiconsIcon icon={MusicNote01Icon} size={14} />
              Now Playing
            </div>
            <p className="truncate text-sm font-semibold text-foreground leading-snug mt-0.5">
              {music.trackName}
            </p>
            <p className="truncate text-xs sm:text-sm text-muted-foreground">
              {music.artistName}
              {music.albumName ? ` · ${music.albumName}` : ""}
            </p>
          </div>
        </Link>
      ) : null}

      {game ? (
        <div
          className={cn(
            "flex items-center border border-border bg-card min-w-0",
            isSidebar
              ? "w-full gap-3 rounded-[var(--radius)] px-3 py-2.5"
              : "gap-3.5 rounded-[var(--panel-radius)] px-4 py-3 max-w-sm",
          )}
        >
          <MediaPoster
            src={game.posterUrl}
            alt={game.gameName}
            kind="game"
            size="sm"
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-xs sm:text-sm font-medium text-emerald-600 dark:text-emerald-400">
              <span className="inline-block h-2 w-2 shrink-0 rounded-full bg-emerald-500 animate-pulse" />
              <HugeiconsIcon icon={GameController01Icon} size={14} />
              Playing on Steam
            </div>
            {game.itemId ? (
              <Link
                to="/item/$id"
                params={{ id: game.itemId }}
                onClick={onNavigate}
                className="block truncate text-sm font-semibold text-foreground leading-snug mt-0.5 hover:underline"
              >
                {game.gameName}
              </Link>
            ) : (
              <p className="truncate text-sm font-semibold text-foreground leading-snug mt-0.5">
                {game.gameName}
              </p>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
