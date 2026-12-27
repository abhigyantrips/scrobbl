import { createContext, useContext } from "react";
import { LIBRARY_SECTION_LABELS, SLUG_TO_KIND } from "./library-routes";

export type PreviousRouteInfo = {
  pathname: string;
  label: string;
};

export function labelForPathname(pathname: string): string | null {
  if (pathname === "/") return "Overview";
  if (pathname === "/diary") return "Diary";
  if (pathname === "/music") return "Music";
  if (pathname.startsWith("/library/")) {
    const slug = pathname.slice("/library/".length).split("/")[0];
    const kind = SLUG_TO_KIND[slug];
    if (kind) return LIBRARY_SECTION_LABELS[kind];
  }
  if (pathname === "/settings") return "Settings";
  return null;
}

export const NavHistoryContext = createContext<PreviousRouteInfo | null>(null);

export function usePreviousRoute(): PreviousRouteInfo | null {
  return useContext(NavHistoryContext);
}
