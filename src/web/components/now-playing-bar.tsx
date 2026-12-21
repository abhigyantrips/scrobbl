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
import { MediaPoster } from "./media-poster";

export function NowPlayingStrip({
  music,
  game,
}: {
  music: MusicNowPlayingInfo | null;
  game: GameNowPlayingInfo | null;
}) {
  if (!music && !game) return null;

  return (
    <div className="flex flex-wrap items-center gap-3.5">
      {music ? (
        <Link
          to="/music"
          className="flex items-center gap-3.5 rounded-[var(--panel-radius)] border border-border bg-card px-4 py-3 hover:bg-secondary/40 transition-colors min-w-0 max-w-md hover:no-underline"
        >
          <MediaPoster
            src={music.artUrl}
            alt={music.albumName || music.trackName}
            kind="music"
            size="sm"
            square
          />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-sm font-medium text-indigo-600 dark:text-indigo-400">
              <span className="inline-block h-2 w-2 rounded-full bg-indigo-500 animate-pulse" />
              <HugeiconsIcon icon={MusicNote01Icon} size={14} />
              Now Playing
            </div>
            <p className="truncate text-sm font-semibold text-foreground leading-snug mt-0.5">
              {music.trackName}
            </p>
            <p className="truncate text-sm text-muted-foreground">
              {music.artistName}
              {music.albumName ? ` · ${music.albumName}` : ""}
            </p>
          </div>
        </Link>
      ) : null}

      {game ? (
        <div className="flex items-center gap-3.5 rounded-[var(--panel-radius)] border border-border bg-card px-4 py-3 min-w-0 max-w-sm">
          <MediaPoster
            src={game.posterUrl}
            alt={game.gameName}
            kind="game"
            size="sm"
          />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-sm font-medium text-emerald-600 dark:text-emerald-400">
              <span className="inline-block h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
              <HugeiconsIcon icon={GameController01Icon} size={14} />
              Playing on Steam
            </div>
            {game.itemId ? (
              <Link
                to="/item/$id"
                params={{ id: game.itemId }}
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

export function HeaderNowPlayingPill({
  music,
  game,
}: {
  music: MusicNowPlayingInfo | null;
  game: GameNowPlayingInfo | null;
}) {
  if (music) {
    return (
      <Link
        to="/music"
        title={`Now Playing: ${music.trackName} — ${music.artistName}`}
        className="hidden lg:inline-flex h-[var(--control-height)] items-center gap-2 max-w-56 rounded-[var(--radius)] bg-secondary px-3 text-sm text-muted-foreground hover:bg-[var(--control-hover)] hover:text-foreground transition-colors hover:no-underline"
      >
        <span className="h-2 w-2 shrink-0 rounded-full bg-indigo-500 animate-pulse" />
        <span className="truncate font-medium text-foreground">
          {music.trackName}
        </span>
        <span className="truncate">· {music.artistName}</span>
      </Link>
    );
  }
  if (game) {
    return (
      <div
        title={`Playing: ${game.gameName}`}
        className="hidden lg:inline-flex h-[var(--control-height)] items-center gap-2 max-w-52 rounded-[var(--radius)] bg-secondary px-3 text-sm text-muted-foreground"
      >
        <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500 animate-pulse" />
        <span className="truncate font-medium text-foreground">
          {game.gameName}
        </span>
      </div>
    );
  }
  return null;
}
