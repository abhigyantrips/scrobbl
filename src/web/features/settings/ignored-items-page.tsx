import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Add01Icon,
  ArrowLeft01Icon,
  Search01Icon,
  ViewIcon,
  ViewOffIcon,
} from "@hugeicons/core-free-icons";
import { useEffect, useMemo, useState } from "react";
import {
  MEDIA_KINDS,
  type MediaKind,
  type SearchResultItem,
  type TrackedGameCandidate,
} from "../../../shared/types";
import {
  fetchIgnoredItems,
  ignoreMediaItem,
  searchMedia,
  unignoreMediaItem,
  type IgnoreMediaItemPayload,
} from "@/lib/api";
import {
  formatDuration,
  formatRelativeTime,
  MEDIA_KIND_COLORS,
  MEDIA_KIND_LABELS,
  MEDIA_KIND_SINGULAR,
} from "@/lib/format";
import { invalidateMediaQueries } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { Empty } from "@/components/empty";
import { MediaPoster } from "@/components/media-poster";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";

export function IgnoredItemsPage() {
  const queryClient = useQueryClient();
  const [kind, setKind] = useState<MediaKind>("game");
  const [searchText, setSearchText] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [pendingKey, setPendingKey] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(searchText.trim()), 250);
    return () => clearTimeout(timer);
  }, [searchText]);

  const ignoredQuery = useQuery({
    queryKey: ["ignored-items"],
    queryFn: fetchIgnoredItems,
  });

  const searchQuery = useQuery({
    queryKey: ["ignore-search", kind, debouncedQuery],
    queryFn: () => searchMedia(kind, debouncedQuery),
    enabled: debouncedQuery.length >= 2,
  });

  const ignoreMutation = useMutation({
    mutationFn: async (input: {
      key: string;
      payload: IgnoreMediaItemPayload;
    }) => {
      setActionError(null);
      setPendingKey(input.key);
      return ignoreMediaItem(input.payload);
    },
    onSuccess: async (res) => {
      await invalidateMediaQueries(queryClient, res.item.id);
      await queryClient.invalidateQueries({ queryKey: ["ignore-search"] });
    },
    onError: (err) => {
      setActionError(
        err instanceof Error ? err.message : "Failed to ignore item",
      );
    },
    onSettled: () => {
      setPendingKey(null);
    },
  });

  const unignoreMutation = useMutation({
    mutationFn: async (id: string) => {
      setActionError(null);
      setPendingKey(`unignore:${id}`);
      return unignoreMediaItem(id);
    },
    onSuccess: async (_res, id) => {
      await invalidateMediaQueries(queryClient, id);
      await queryClient.invalidateQueries({ queryKey: ["ignore-search"] });
    },
    onError: (err) => {
      setActionError(
        err instanceof Error ? err.message : "Failed to un-ignore item",
      );
    },
    onSettled: () => {
      setPendingKey(null);
    },
  });

  const ignoredIds = useMemo(
    () => new Set((ignoredQuery.data?.items ?? []).map((entry) => entry.item.id)),
    [ignoredQuery.data?.items],
  );

  const ignoredExternalKeys = useMemo(
    () =>
      new Set(
        (ignoredQuery.data?.items ?? []).map(
          (entry) =>
            `${entry.item.provider}:${entry.item.kind}:${entry.item.externalId}`,
        ),
      ),
    [ignoredQuery.data?.items],
  );

  const filteredTrackedGames = useMemo(() => {
    const games = ignoredQuery.data?.trackedGames ?? [];
    if (kind !== "game") return [];
    const q = searchText.trim().toLowerCase();
    if (!q) return games.slice(0, 12);
    return games
      .filter((game) => game.gameName.toLowerCase().includes(q))
      .slice(0, 12);
  }, [ignoredQuery.data?.trackedGames, kind, searchText]);

  const handleIgnoreSearchResult = (candidate: SearchResultItem) => {
    const key = `search:${candidate.provider}:${candidate.kind}:${candidate.externalId}`;
    if (candidate.source === "local" && candidate.itemId) {
      ignoreMutation.mutate({
        key,
        payload: { itemId: candidate.itemId },
      });
      return;
    }
    ignoreMutation.mutate({
      key,
      payload: {
        item: {
          kind: candidate.kind,
          provider: candidate.provider,
          externalId: candidate.externalId,
          title: candidate.title,
          subtitle: candidate.subtitle,
          year: candidate.year,
          posterUrl: candidate.posterUrl,
          runtimeMinutes: candidate.runtimeMinutes,
          pageCount: candidate.pageCount,
          episodeCount: candidate.episodeCount,
          metadata: candidate.metadata,
        },
      },
    });
  };

  const handleIgnoreManualTitle = () => {
    const title = searchText.trim();
    if (!title) return;
    ignoreMutation.mutate(
      {
        key: `manual:${kind}:${title.toLowerCase()}`,
        payload: {
          item: {
            kind,
            provider: "manual",
            title,
          },
        },
      },
      {
        onSuccess: () => {
          setSearchText("");
          setDebouncedQuery("");
        },
      },
    );
  };

  const handleIgnoreTrackedGame = (game: TrackedGameCandidate) => {
    ignoreMutation.mutate({
      key: `sync:${game.platform}:${game.externalGameId}`,
      payload: {
        gameSync: {
          platform: game.platform,
          externalGameId: game.externalGameId,
        },
      },
    });
  };

  const ignoredItems = ignoredQuery.data?.items ?? [];
  const totalTrackedGames = ignoredQuery.data?.trackedGames.length ?? 0;

  return (
    <main className="page-shell space-y-6">
      <Link
        to="/settings"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
      >
        <HugeiconsIcon icon={ArrowLeft01Icon} size={15} />
        Back to Settings
      </Link>

      <div className="page-heading">
        <div>
          <h1>Ignored Items</h1>
          <p>
            Sessions for ignored items are still logged automatically and
            manually, but hidden from the public Read API and feeds.
          </p>
        </div>
      </div>

      {actionError ? (
        <div className="error-banner" role="alert">
          {actionError}
        </div>
      ) : null}

      {/* Add item to ignore */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Add Item to Ignore</CardTitle>
            <CardDescription>
              Search your library or metadata providers to ignore items before
              auto-tracking picks them up
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {MEDIA_KINDS.map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setKind(k)}
                className={cn(
                  "rounded-[var(--radius)] border px-3.5 py-1.5 text-sm font-medium transition-colors cursor-pointer",
                  kind === k
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-transparent bg-secondary text-secondary-foreground hover:bg-[var(--control-hover)]",
                )}
              >
                {MEDIA_KIND_LABELS[k]}
              </button>
            ))}
          </div>

          <div className="search-field">
            <HugeiconsIcon
              icon={Search01Icon}
              size={16}
              className="shrink-0"
            />
            <Input
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder={
                kind === "game"
                  ? "Search games or filter synced Steam / Epic library…"
                  : `Search ${MEDIA_KIND_LABELS[kind].toLowerCase()}…`
              }
            />
          </div>

          {/* Search results */}
          {debouncedQuery.length >= 2 ? (
            <div className="space-y-2.5">
              {searchQuery.isLoading ? (
                <p className="text-sm text-muted-foreground">Searching…</p>
              ) : searchQuery.error ? (
                <p className="text-sm text-destructive">
                  {searchQuery.error instanceof Error
                    ? searchQuery.error.message
                    : "Search failed"}
                </p>
              ) : (
                <>
                  {searchQuery.data?.providerError ? (
                    <p className="text-sm text-muted-foreground">
                      Provider note: {searchQuery.data.providerError}
                    </p>
                  ) : null}

                  {(searchQuery.data?.results ?? []).length > 0 ? (
                    <ul className="divide-y divide-border rounded-[var(--radius)] border border-border overflow-hidden">
                      {(searchQuery.data?.results ?? []).map((candidate) => {
                        const rowKey = `search:${candidate.provider}:${candidate.kind}:${candidate.externalId}`;
                        const alreadyIgnored =
                          Boolean(candidate.ignored) ||
                          (candidate.itemId
                            ? ignoredIds.has(candidate.itemId)
                            : false) ||
                          ignoredExternalKeys.has(
                            `${candidate.provider}:${candidate.kind}:${candidate.externalId}`,
                          );
                        const isBusy =
                          ignoreMutation.isPending && pendingKey === rowKey;

                        return (
                          <li
                            key={rowKey}
                            className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-background"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <MediaPoster
                                src={candidate.posterUrl}
                                alt={candidate.title}
                                kind={candidate.kind}
                                size="sm"
                              />
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-medium text-sm text-foreground truncate">
                                    {candidate.title}
                                  </span>
                                  {candidate.year ? (
                                    <span className="text-xs text-muted-foreground tabular-nums">
                                      {candidate.year}
                                    </span>
                                  ) : null}
                                  <Badge variant="outline">
                                    {candidate.source === "local"
                                      ? "In library"
                                      : candidate.provider.toUpperCase()}
                                  </Badge>
                                </div>
                                {candidate.subtitle ? (
                                  <p className="text-xs text-muted-foreground truncate">
                                    {candidate.subtitle}
                                  </p>
                                ) : null}
                              </div>
                            </div>

                            {alreadyIgnored ? (
                              <Badge variant="secondary" className="shrink-0">
                                <HugeiconsIcon icon={ViewOffIcon} size={13} />
                                Ignored
                              </Badge>
                            ) : (
                              <Button
                                size="sm"
                                variant="outline"
                                className="shrink-0"
                                disabled={ignoreMutation.isPending}
                                onClick={() =>
                                  handleIgnoreSearchResult(candidate)
                                }
                              >
                                <HugeiconsIcon icon={ViewOffIcon} size={14} />
                                {isBusy ? "Ignoring…" : "Ignore"}
                              </Button>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      No matching {MEDIA_KIND_LABELS[kind].toLowerCase()} found.
                    </p>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius)] border border-dashed border-border bg-background px-3.5 py-2.5">
                    <span className="text-sm text-muted-foreground">
                      Can&apos;t find it? Add{" "}
                      <span className="font-medium text-foreground">
                        &ldquo;{searchText.trim()}&rdquo;
                      </span>{" "}
                      as a manual {MEDIA_KIND_SINGULAR[kind].toLowerCase()}.
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={ignoreMutation.isPending}
                      onClick={handleIgnoreManualTitle}
                    >
                      <HugeiconsIcon icon={Add01Icon} size={14} />
                      Add &amp; ignore
                    </Button>
                  </div>
                </>
              )}
            </div>
          ) : null}

          {/* Tracked Steam / Epic games quick-pick */}
          {kind === "game" && filteredTrackedGames.length > 0 ? (
            <div className="space-y-2.5 pt-2 border-t border-border">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium text-foreground">
                  Synced Store Games
                </p>
                <span className="text-xs text-muted-foreground tabular-nums">
                  Showing {filteredTrackedGames.length} of {totalTrackedGames}{" "}
                  unignored
                </span>
              </div>
              <ul className="divide-y divide-border rounded-[var(--radius)] border border-border overflow-hidden">
                {filteredTrackedGames.map((game) => {
                  const rowKey = `sync:${game.platform}:${game.externalGameId}`;
                  const isBusy =
                    ignoreMutation.isPending && pendingKey === rowKey;
                  return (
                    <li
                      key={rowKey}
                      className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 bg-background"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-sm text-foreground truncate">
                            {game.gameName}
                          </span>
                          <Badge variant="outline">
                            {game.platform === "steam" ? "Steam" : "Epic"}
                          </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground tabular-nums">
                          {game.playtimeMinutes > 0
                            ? `${formatDuration(game.playtimeMinutes)} lifetime`
                            : "0m lifetime"}
                          {game.lastPlayedAt
                            ? ` · Last played ${formatRelativeTime(game.lastPlayedAt)}`
                            : ""}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        className="shrink-0"
                        disabled={ignoreMutation.isPending}
                        onClick={() => handleIgnoreTrackedGame(game)}
                      >
                        <HugeiconsIcon icon={ViewOffIcon} size={14} />
                        {isBusy ? "Ignoring…" : "Ignore"}
                      </Button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* Current ignored items list */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Ignored Items ({ignoredItems.length})</CardTitle>
            <CardDescription>
              Media items excluded from the public API and feeds
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          {ignoredQuery.isLoading ? (
            <div className="loading-state">Loading ignored items…</div>
          ) : ignoredItems.length === 0 ? (
            <Empty text="No ignored media items yet." />
          ) : (
            <ul className="divide-y divide-border rounded-[var(--radius)] border border-border overflow-hidden">
              {ignoredItems.map(({ item, logCount, lastLoggedAt }) => {
                const isBusy =
                  unignoreMutation.isPending &&
                  pendingKey === `unignore:${item.id}`;
                return (
                  <li
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-background"
                  >
                    <div className="flex items-center gap-3.5 min-w-0 flex-1">
                      <Link
                        to="/item/$id"
                        params={{ id: item.id }}
                        className="shrink-0"
                      >
                        <MediaPoster
                          src={item.posterUrl}
                          alt={item.title}
                          kind={item.kind}
                          size="sm"
                        />
                      </Link>
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            to="/item/$id"
                            params={{ id: item.id }}
                            className="font-semibold text-sm text-foreground hover:underline truncate"
                          >
                            {item.title}
                          </Link>
                          <Badge className={MEDIA_KIND_COLORS[item.kind].badge}>
                            {MEDIA_KIND_SINGULAR[item.kind]}
                          </Badge>
                          {item.year ? (
                            <span className="text-xs text-muted-foreground tabular-nums">
                              {item.year}
                            </span>
                          ) : null}
                        </div>
                        <p className="text-xs text-muted-foreground tabular-nums">
                          {logCount > 0
                            ? `${logCount} ${logCount === 1 ? "log" : "logs"}${lastLoggedAt ? ` · Last logged ${formatRelativeTime(lastLoggedAt)}` : ""}`
                            : "No logs yet"}
                        </p>
                      </div>
                    </div>

                    <Button
                      size="sm"
                      variant="outline"
                      className="shrink-0"
                      disabled={unignoreMutation.isPending}
                      onClick={() => unignoreMutation.mutate(item.id)}
                    >
                      <HugeiconsIcon icon={ViewIcon} size={14} />
                      {isBusy ? "Restoring…" : "Un-ignore"}
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
