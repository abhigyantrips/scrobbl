import type { LibrarySection, MediaKind } from "../../shared/types";

export const MEDIA_KIND_SLUGS = [
  "movies",
  "tv",
  "anime",
  "games",
  "books",
] as const;

export type MediaKindSlug = (typeof MEDIA_KIND_SLUGS)[number];

export const KIND_TO_SLUG: Record<MediaKind, MediaKindSlug> = {
  movie: "movies",
  tv: "tv",
  anime: "anime",
  game: "games",
  book: "books",
};

export const SLUG_TO_KIND: Record<string, MediaKind | undefined> = {
  movies: "movie",
  tv: "tv",
  anime: "anime",
  games: "game",
  books: "book",
};

export const LIBRARY_SECTION_LABELS: Record<LibrarySection, string> = {
  movie: "Movies",
  tv: "TV",
  anime: "Anime",
  game: "Games",
  book: "Books",
  music: "Music",
};

export function libraryPathForSection(section: LibrarySection): string {
  if (section === "music") return "/music";
  return `/library/${KIND_TO_SLUG[section]}`;
}
