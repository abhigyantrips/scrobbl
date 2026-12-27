import { createFileRoute, redirect } from "@tanstack/react-router";
import { LIBRARY_SORTS, type LibrarySort } from "../../shared/types";
import { SLUG_TO_KIND } from "@/lib/library-routes";
import { MediaLibraryPage } from "@/features/library/media-library-page";

export type LibraryViewMode = "grid" | "list";

export type LibrarySearch = {
  q?: string;
  tag?: string;
  sort?: LibrarySort;
  view?: LibraryViewMode;
};

function isLibrarySort(value: unknown): value is LibrarySort {
  return (
    typeof value === "string" &&
    (LIBRARY_SORTS as readonly string[]).includes(value)
  );
}

function asNonEmpty(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function LibraryRouteComponent() {
  const { kind: slug } = Route.useParams();
  const kind = SLUG_TO_KIND[slug];
  if (!kind) return null;
  return <MediaLibraryPage kind={kind} slug={slug} />;
}

export const Route = createFileRoute("/library/$kind")({
  beforeLoad: ({ params }) => {
    if (!SLUG_TO_KIND[params.kind]) {
      throw redirect({ to: "/diary", replace: true });
    }
  },
  validateSearch: (search: Record<string, unknown>): LibrarySearch => ({
    q: asNonEmpty(search.q),
    tag: asNonEmpty(search.tag),
    sort:
      isLibrarySort(search.sort) && search.sort !== "recent"
        ? search.sort
        : undefined,
    view: search.view === "list" ? "list" : undefined,
  }),
  component: LibraryRouteComponent,
});
