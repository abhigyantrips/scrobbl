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
    <div className="flex flex-wrap items-center gap-3">
      {music ? (
        <Link
          to="/music"
          className="flex items-center gap-3 rounded-xl border bg-card px-3.5 py-2.5 shadow-2xs hover:bg-muted/40 transition-colors min-w-0 max-w-md"
        >
          <MediaPoster
            src={music.artUrl}
            alt={music.albumName || music.trackName}
            kind="music"
            size="sm"
            square
          />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
              <span className="inline-block h-1.5 w-1.5 rounded-full bg-indigo-500 animate-pulse" />
              <HugeiconsIcon icon={MusicNote01Icon} size={12} />
              Now Playing
            </div>
            <p className="truncate text-sm font-medium leading-tight mt-0.5">
              {music.trackName}
            </p>
            <p className="truncate text-xs text-muted-foreground">
              {music.artistName}
              {music.albumName ? ` · ${music.albumName}` : ""}
            </p>
          </div>
        </Link>
      ) : null}

      {game ? (
        <div className="flex items-center gap-3 rounded-xl border bg-card px-3.5 py-2.5 shadow-2xs min-w-0 max-w-sm">
          <MediaPoster
            src={game.posterUrl}
            alt={game.gameName}
            kind="game"
            size="sm"
          />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
              <span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
              <HugeiconsIcon icon={GameController01Icon} size={12} />
              Playing on Steam
            </div>
            {game.itemId ? (
              <Link
                to="/item/$id"
                params={{ id: game.itemId }}
                className="block truncate text-sm font-medium leading-tight mt-0.5 hover:underline"
              >
                {game.gameName}
              </Link>
            ) : (
              <p className="truncate text-sm font-medium leading-tight mt-0.5">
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
        className="hidden lg:flex items-center gap-1.5 max-w-52 rounded-full border bg-muted/60 px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
      >
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-indigo-500 animate-pulse" />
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
        className="hidden lg:flex items-center gap-1.5 max-w-48 rounded-full border bg-muted/60 px-2.5 py-1 text-xs text-muted-foreground"
      >
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500 animate-pulse" />
        <span className="truncate">Playing {game.gameName}</span>
      </div>
    );
  }
  return null;
}
