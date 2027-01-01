import { HugeiconsIcon } from "@hugeicons/react";
import { Add01Icon, Search01Icon } from "@hugeicons/core-free-icons";
import type {
  MediaItem,
  MediaKind,
  SearchResponse,
  SearchResultItem,
} from "../../../shared/types";
import { formatShortDate, MEDIA_KIND_PROSE_PLURAL } from "@/lib/format";
import { MediaPoster } from "@/components/media-poster";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { RecentPick } from "./types";

export function MediaSearchStep({
  kind,
  searchQuery,
  onSearchQueryChange,
  debouncedQuery,
  recentPicks,
  searchData,
  isFetching,
  isError,
  error,
  onSelectRecentPick,
  onSelectSearchResult,
  onStartManual,
}: {
  kind: MediaKind;
  searchQuery: string;
  onSearchQueryChange: (next: string) => void;
  debouncedQuery: string;
  recentPicks: RecentPick[];
  searchData?: SearchResponse;
  isFetching: boolean;
  isError: boolean;
  error: unknown;
  onSelectRecentPick: (item: MediaItem) => void;
  onSelectSearchResult: (item: SearchResultItem) => void;
  onStartManual: () => void;
}) {
  return (
    <div className="space-y-3">
      <div className="search-field">
        <HugeiconsIcon icon={Search01Icon} size={16} className="shrink-0" />
        <Input
          autoFocus
          value={searchQuery}
          onChange={(e) => onSearchQueryChange(e.target.value)}
          placeholder={`Search ${MEDIA_KIND_PROSE_PLURAL[kind]}…`}
        />
      </div>

      {!debouncedQuery && recentPicks.length > 0 ? (
        <div className="space-y-2">
          <p className="text-xs font-medium text-muted-foreground px-0.5">
            Recent picks
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {recentPicks.map((pick) => (
              <button
                key={pick.item.id}
                type="button"
                onClick={() => onSelectRecentPick(pick.item)}
                className="flex w-full items-center gap-2.5 rounded-[var(--radius)] border border-border bg-background p-2 text-left hover:bg-secondary/70 transition-colors cursor-pointer min-w-0"
              >
                <MediaPoster
                  src={pick.item.posterUrl}
                  alt={pick.item.title}
                  kind={pick.item.kind}
                  size="xs"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-foreground">
                    {pick.item.title}
                  </p>
                  <p className="truncate text-xs text-muted-foreground tabular-nums">
                    {pick.lastUnit} · {formatShortDate(pick.lastDate)}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {isFetching ? (
        <p className="text-sm text-muted-foreground px-1">Searching…</p>
      ) : null}

      {isError ? (
        <p className="text-sm text-destructive px-1" role="alert">
          {error instanceof Error ? error.message : "Search failed."}
        </p>
      ) : null}

      {searchData?.providerError ? (
        <div
          role="status"
          className="rounded-[var(--radius)] border border-border bg-[var(--warning)] px-3 py-2 text-sm text-[var(--warning-foreground)]"
        >
          Upstream provider error: {searchData.providerError}
        </div>
      ) : null}

      {searchData ? (
        <div className="space-y-2 max-h-64 overflow-y-auto pr-0.5">
          {searchData.results.map((item) => (
            <button
              key={`${item.source}-${item.provider}-${item.externalId}`}
              type="button"
              onClick={() => onSelectSearchResult(item)}
              className="flex w-full items-center gap-3 rounded-[var(--radius)] border border-border bg-background p-2.5 text-left hover:bg-secondary/70 transition-colors cursor-pointer"
            >
              <MediaPoster
                src={item.posterUrl}
                alt={item.title}
                kind={item.kind}
                size="xs"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm font-medium text-foreground">
                    {item.title}
                  </span>
                  {item.year ? (
                    <span className="text-sm text-muted-foreground tabular-nums">
                      {item.year}
                    </span>
                  ) : null}
                </div>
                {item.subtitle ? (
                  <p className="truncate text-sm text-muted-foreground">
                    {item.subtitle}
                  </p>
                ) : null}
              </div>
              {item.source === "local" ? (
                <Badge variant="success">Logged before</Badge>
              ) : (
                <Badge variant="outline" className="uppercase">
                  {item.provider}
                </Badge>
              )}
            </button>
          ))}

          {!isFetching && searchData.results.length === 0 ? (
            <p className="text-sm text-muted-foreground px-1">
              No matches found
              {!searchData.providerConfigured
                ? " (upstream provider key not configured)"
                : ""}
              .
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="pt-3 flex items-center justify-between gap-3 border-t border-border">
        <span className="text-sm text-muted-foreground">
          Not listed or obscure title?
        </span>
        <Button size="sm" variant="outline" onClick={onStartManual}>
          <HugeiconsIcon icon={Add01Icon} size={15} />
          Create Manual Entry
        </Button>
      </div>
    </div>
  );
}
