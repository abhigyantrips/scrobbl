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

  if (isSidebar) {
    return (
      <div className={cn("flex flex-col gap-2", className)}>
        {music ? (
          <Link
            to="/music"
            onClick={onNavigate}
            className="block w-full min-w-0 space-y-2 rounded-[var(--radius)] border border-border bg-card p-2.5 transition-colors hover:bg-secondary/40 hover:no-underline"
          >
            <div className="flex items-center justify-between gap-1.5 text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-indigo-500 animate-pulse" />
                Now Playing
              </span>
              <HugeiconsIcon
                icon={MusicNote01Icon}
                size={12}
                className="shrink-0 opacity-80"
              />
            </div>
            <div className="flex items-center gap-2.5 min-w-0">
              <MediaPoster
                src={music.artUrl}
                alt={music.albumName || music.trackName}
                kind="music"
                size="xs"
                square
              />
              <div className="min-w-0 flex-1">
                <p
                  className="truncate text-[13px] font-medium text-foreground leading-tight"
                  title={music.trackName}
                >
                  {music.trackName}
                </p>
                <p
                  className="truncate text-xs text-muted-foreground leading-tight mt-0.5"
                  title={
                    music.albumName
                      ? `${music.artistName} · ${music.albumName}`
                      : music.artistName
                  }
                >
                  {music.artistName}
                </p>
              </div>
            </div>
          </Link>
        ) : null}

        {game ? (
          <div className="w-full min-w-0 space-y-2 rounded-[var(--radius)] border border-border bg-card p-2.5">
            <div className="flex items-center justify-between gap-1.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500 animate-pulse" />
                Playing on Steam
              </span>
              <HugeiconsIcon
                icon={GameController01Icon}
                size={12}
                className="shrink-0 opacity-80"
              />
            </div>
            <div className="flex items-center gap-2.5 min-w-0">
              <MediaPoster
                src={game.posterUrl}
                alt={game.gameName}
                kind="game"
                size="xs"
              />
              <div className="min-w-0 flex-1">
                {game.itemId ? (
                  <Link
                    to="/item/$id"
                    params={{ id: game.itemId }}
                    onClick={onNavigate}
                    title={game.gameName}
                    className="block truncate text-[13px] font-medium text-foreground leading-tight hover:underline"
                  >
                    {game.gameName}
                  </Link>
                ) : (
                  <p
                    title={game.gameName}
                    className="truncate text-[13px] font-medium text-foreground leading-tight"
                  >
                    {game.gameName}
                  </p>
                )}
              </div>
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className={cn("flex flex-wrap items-center gap-3.5", className)}>
      {music ? (
        <Link
          to="/music"
          onClick={onNavigate}
          className="flex items-center gap-3.5 rounded-[var(--panel-radius)] border border-border bg-card px-4 py-3 max-w-md hover:bg-secondary/40 transition-colors min-w-0 hover:no-underline"
        >
          <MediaPoster
            src={music.artUrl}
            alt={music.albumName || music.trackName}
            kind="music"
            size="sm"
            square
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 whitespace-nowrap text-xs sm:text-sm font-medium text-indigo-600 dark:text-indigo-400">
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
        <div className="flex items-center gap-3.5 rounded-[var(--panel-radius)] border border-border bg-card px-4 py-3 max-w-sm min-w-0">
          <MediaPoster
            src={game.posterUrl}
            alt={game.gameName}
            kind="game"
            size="sm"
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 whitespace-nowrap text-xs sm:text-sm font-medium text-emerald-600 dark:text-emerald-400">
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
