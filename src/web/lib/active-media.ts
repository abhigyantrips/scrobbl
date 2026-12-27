import { useQuery } from "@tanstack/react-query";
import { useRouterState } from "@tanstack/react-router";
import type { LibrarySection } from "../../shared/types";
import { fetchItemDetail } from "./api";
import { SLUG_TO_KIND } from "./library-routes";

export function useActiveMediaSection(): LibrarySection | null {
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  const itemId = pathname.startsWith("/item/")
    ? decodeURIComponent(pathname.slice("/item/".length).split("/")[0] || "")
    : null;

  const { data: itemDetail } = useQuery({
    queryKey: ["item", itemId],
    queryFn: () => fetchItemDetail(itemId!),
    enabled: Boolean(itemId),
  });

  if (pathname === "/music" || pathname.startsWith("/music/")) {
    return "music";
  }
  if (pathname.startsWith("/library/")) {
    const slug = pathname.slice("/library/".length).split("/")[0];
    return SLUG_TO_KIND[slug] ?? null;
  }
  if (itemId && itemDetail?.item.kind) {
    return itemDetail.item.kind;
  }
  return null;
}
