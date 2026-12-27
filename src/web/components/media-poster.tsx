import { HugeiconsIcon } from "@hugeicons/react";
import {
  BookOpen01Icon,
  Film01Icon,
  GameController01Icon,
  MusicNote01Icon,
  SparklesIcon,
  Tv01Icon,
} from "@hugeicons/core-free-icons";
import { useEffect, useState } from "react";
import type { MediaKind } from "../../shared/types";
import { cn } from "@/lib/utils";

const KIND_ICON = {
  movie: Film01Icon,
  tv: Tv01Icon,
  anime: SparklesIcon,
  game: GameController01Icon,
  book: BookOpen01Icon,
  music: MusicNote01Icon,
} as const;

export function KindIcon({
  kind,
  size = 15,
  className,
  color,
}: {
  kind: MediaKind | "music";
  size?: number;
  className?: string;
  color?: string;
}) {
  return (
    <HugeiconsIcon
      icon={KIND_ICON[kind]}
      size={size}
      color={color}
      className={className}
    />
  );
}

export function MediaPoster({
  src,
  alt,
  kind,
  size = "sm",
  square = false,
  className,
}: {
  src?: string | null;
  alt: string;
  kind: MediaKind | "music";
  size?: "2xs" | "xs" | "sm" | "md" | "lg";
  square?: boolean;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const dims = square
    ? {
        "2xs": "h-7 w-7",
        xs: "h-9 w-9",
        sm: "h-11 w-11",
        md: "h-14 w-14",
        lg: "h-24 w-24",
      }[size]
    : {
        "2xs": "h-[34px] w-6",
        xs: "h-11 w-8",
        sm: "h-14 w-10",
        md: "h-20 w-14",
        lg: "h-44 w-30",
      }[size];

  const radius = size === "lg" ? "rounded-[6px]" : "rounded-[4px]";

  if (!src || failed) {
    return (
      <div
        className={cn(
          "shrink-0 border border-border bg-secondary flex items-center justify-center text-muted-foreground",
          radius,
          dims,
          className,
        )}
        aria-label={alt}
      >
        <KindIcon
          kind={kind}
          size={size === "lg" ? 28 : size === "2xs" ? 13 : 16}
        />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      onError={() => setFailed(true)}
      className={cn(
        "shrink-0 border border-border object-cover bg-secondary",
        radius,
        dims,
        className,
      )}
    />
  );
}
