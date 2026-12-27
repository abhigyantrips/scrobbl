import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Cancel01Icon,
  MusicNote01Icon,
  Search01Icon,
  Settings02Icon,
} from "@hugeicons/core-free-icons";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  matchByDataKey,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { MusicListenItem, TimeRange } from "../../../shared/types";
import type { MusicSearch } from "@/routes/music";
import { fetchMusic } from "@/lib/api";
import {
  formatClockTime,
  formatHoursCompact,
  formatLedgerDayHeading,
  formatShortDate,
  formatShortDateWithWeekday,
  MEDIA_KIND_COLORS,
} from "@/lib/format";
import { cn } from "@/lib/utils";
import { Empty } from "@/components/empty";
import { MediaPoster } from "@/components/media-poster";
import { PageLink } from "@/components/page-link";
import { MusicSkeleton } from "@/components/page-skeletons";
import { RangeSwitcher } from "@/components/range-switcher";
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

const matchByDate = matchByDataKey("date");

export function MusicPage() {
  const search = useSearch({ from: "/music" });
  const navigate = useNavigate({ from: "/music" });
  const range: TimeRange = search.range ?? "30d";
  const debouncedQ = search.q ?? "";
  const activeArtist = search.artist ?? "";
  const activeAlbum = search.album ?? "";
  const activeTrack = search.track ?? "";

  const [searchText, setSearchText] = useState(debouncedQ);
  const listensSectionRef = useRef<HTMLDivElement | null>(null);

  const updateSearch = (patch: Partial<MusicSearch>) => {
    void navigate({
      search: (prev) => {
        const next: MusicSearch = { ...prev, ...patch };
        return {
          range: next.range && next.range !== "30d" ? next.range : undefined,
          q: next.q || undefined,
          artist: next.artist || undefined,
          album: next.album || undefined,
          track: next.track || undefined,
        };
      },
      replace: true,
    });
  };

  const setRange = (next: TimeRange) => {
    updateSearch({ range: next === "30d" ? undefined : next });
  };

  useEffect(() => {
    setSearchText(debouncedQ);
  }, [debouncedQ]);

  useEffect(() => {
    const trimmed = searchText.trim();
    if (trimmed === debouncedQ) return;
    const timer = setTimeout(() => {
      updateSearch({ q: trimmed || undefined });
    }, 200);
    return () => clearTimeout(timer);
  }, [searchText, debouncedQ]);

  const musicQuery = useInfiniteQuery({
    queryKey: ["music", range, debouncedQ, activeArtist, activeAlbum, activeTrack],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      fetchMusic({
        range,
        cursor: pageParam,
        limit: 50,
        q: debouncedQ || undefined,
        artist: activeArtist || undefined,
        album: activeAlbum || undefined,
        track: activeTrack || undefined,
      }),
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
  });

  const isRangeLoading = musicQuery.isPlaceholderData && musicQuery.isFetching;
  const firstPage = musicQuery.data?.pages[0];

  const listensByDay = useMemo(() => {
    const groups = new Map<string, MusicListenItem[]>();
    for (const page of musicQuery.data?.pages ?? []) {
      for (const listen of page.recentListens) {
        const list = groups.get(listen.listenedDate);
        if (list) list.push(listen);
        else groups.set(listen.listenedDate, [listen]);
      }
    }
    return Array.from(groups.entries()).map(([date, listens]) => ({
      date,
      listens,
    }));
  }, [musicQuery.data?.pages]);

  const hasListenFilter = Boolean(
    debouncedQ || activeArtist || activeAlbum || activeTrack,
  );

  const toggleArtistFilter = (artistName: string) => {
    const isSame = activeArtist.toLowerCase() === artistName.toLowerCase() && !activeAlbum && !activeTrack;
    updateSearch(
      isSame
        ? { artist: undefined, album: undefined, track: undefined }
        : { artist: artistName, album: undefined, track: undefined },
    );
    if (!isSame) {
      listensSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  };

  const toggleAlbumFilter = (albumName: string, artistName?: string) => {
    const isSame = activeAlbum.toLowerCase() === albumName.toLowerCase();
    updateSearch(
      isSame
        ? { artist: undefined, album: undefined, track: undefined }
        : { artist: artistName, album: albumName, track: undefined },
    );
    if (!isSame) {
      listensSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  };

  const toggleTrackFilter = (trackName: string, artistName?: string) => {
    const isSame = activeTrack.toLowerCase() === trackName.toLowerCase();
    updateSearch(
      isSame
        ? { artist: undefined, album: undefined, track: undefined }
        : { artist: artistName, album: undefined, track: trackName },
    );
    if (!isSame) {
      listensSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  };

  if (musicQuery.isLoading) {
    return <MusicSkeleton />;
  }

  if (musicQuery.error || !firstPage) {
    return (
      <main className="page-shell">
        <div className="error-banner" role="alert">
          {musicQuery.error instanceof Error
            ? musicQuery.error.message
            : "Failed to load music"}
        </div>
      </main>
    );
  }

  const maxArtistPlays = firstPage.topArtists[0]?.plays || 1;
  const maxAlbumPlays = firstPage.topAlbums[0]?.plays || 1;
  const maxTrackPlays = firstPage.topTracks[0]?.plays || 1;

  return (
    <main className="page-shell space-y-6">
      <div className="page-heading">
        <div>
          <h1>Music</h1>
          <p className="tabular-nums">
            {firstPage.totalListens.toLocaleString()} scrobbles · ~
            {formatHoursCompact(firstPage.estimatedMinutes)} listened
          </p>
        </div>
        <RangeSwitcher
          value={range}
          onChange={setRange}
          loading={isRangeLoading}
        />
      </div>

      {/* Live Now Playing Hero */}
      {firstPage.nowPlaying ? (
        <Card className="[--card-spacing:20px] sm:[--card-spacing:24px] bg-gradient-to-r from-indigo-500/8 via-card to-card border-indigo-500/25">
          <div className="flex items-center gap-4">
            <MediaPoster
              src={firstPage.nowPlaying.artUrl}
              alt={
                firstPage.nowPlaying.albumName ||
                firstPage.nowPlaying.trackName
              }
              kind="music"
              size="lg"
              square
            />
            <div className="min-w-0 space-y-1.5">
              <div className="inline-flex items-center gap-1.5 text-sm font-medium text-indigo-600 dark:text-indigo-400 animate-pulse">
                <HugeiconsIcon
                  icon={MusicNote01Icon}
                  size={16}
                  className="shrink-0"
                />
                Now Playing
              </div>
              <p className="font-heading text-xl sm:text-2xl font-semibold text-foreground truncate">
                {firstPage.nowPlaying.trackName}
              </p>
              <p className="text-sm text-muted-foreground truncate">
                {firstPage.nowPlaying.artistName}
                {firstPage.nowPlaying.albumName
                  ? ` — ${firstPage.nowPlaying.albumName}`
                  : ""}
              </p>
            </div>
          </div>
        </Card>
      ) : null}

      {/* Daily Listening Activity Chart */}
      <Card className="gap-6 [--card-spacing:24px]">
        <CardHeader>
          <div>
            <CardTitle>Scrobbles per Day</CardTitle>
            <CardDescription>Daily listening volume</CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          {firstPage.dailyListens.length === 0 ? (
            <Empty
              text="No music scrobbles recorded in this window."
              action={
                <PageLink
                  to="/settings"
                  search={{ tab: "api" }}
                  variant="action"
                  icon={Settings02Icon}
                >
                  Set Up Scrobbling or Import History
                </PageLink>
              }
            />
          ) : (
            <div className="chart-frame">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={firstPage.dailyListens}
                  margin={{ top: 8, right: 12, left: -12, bottom: 0 }}
                >
                  <CartesianGrid vertical={false} stroke="var(--border)" />
                  <XAxis
                    dataKey="date"
                    tickFormatter={formatShortDate}
                    tick={{
                      fontSize: "var(--text-sm)",
                      fill: "var(--muted-foreground)",
                    }}
                    axisLine={false}
                    tickLine={false}
                    tickMargin={10}
                    minTickGap={32}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{
                      fontSize: "var(--text-sm)",
                      fill: "var(--muted-foreground)",
                    }}
                    axisLine={false}
                    tickLine={false}
                    tickMargin={8}
                  />
                  <Tooltip
                    cursor={{ fill: "var(--foreground)", fillOpacity: 0.05 }}
                    content={({ active, label, payload }) => {
                      if (!active || !payload?.length) return null;
                      const value = Number(payload[0]?.value ?? 0);
                      return (
                        <div className="rounded-lg border border-border bg-card px-3.5 py-2.5 text-sm space-y-1">
                          <p className="font-medium text-foreground">
                            {formatShortDateWithWeekday(String(label ?? ""))}
                          </p>
                          <p className="text-muted-foreground tabular-nums">
                            <span className="font-medium text-foreground">
                              {value.toLocaleString()}
                            </span>{" "}
                            {value === 1 ? "scrobble" : "scrobbles"}
                          </p>
                        </div>
                      );
                    }}
                  />
                  <Bar
                    dataKey="plays"
                    name="Scrobbles"
                    fill={MEDIA_KIND_COLORS.music.chart}
                    radius={[3, 3, 0, 0]}
                    animationMatchBy={matchByDate}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>

      {/* 3-column Top Artists, Albums, Tracks (clickable to filter listens) */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Top Artists */}
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Top Artists</CardTitle>
              <CardDescription>Click to filter listens</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {firstPage.topArtists.length === 0 ? (
              <p className="text-sm text-muted-foreground">No data yet.</p>
            ) : (
              <ol className="space-y-1.5">
                {firstPage.topArtists.slice(0, 10).map((artist, idx) => {
                  const pct = Math.max(
                    6,
                    Math.round((artist.plays / maxArtistPlays) * 100),
                  );
                  const isSelected =
                    activeArtist.toLowerCase() === artist.name.toLowerCase() &&
                    !activeAlbum &&
                    !activeTrack;
                  return (
                    <li key={artist.name}>
                      <button
                        type="button"
                        onClick={() => toggleArtistFilter(artist.name)}
                        className={cn(
                          "w-full rounded-md px-2 py-1.5 -mx-2 text-left transition-colors cursor-pointer space-y-1.5",
                          isSelected
                            ? "bg-secondary text-foreground"
                            : "hover:bg-secondary/60",
                        )}
                      >
                        <div className="flex items-center justify-between gap-2 text-sm">
                          <span className="truncate text-foreground font-medium">
                            <span className="text-muted-foreground font-normal mr-2 tabular-nums">
                              {idx + 1}.
                            </span>
                            {artist.name}
                          </span>
                          <span className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums">
                            {artist.plays}
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-secondary overflow-hidden">
                          <div
                            className="h-full rounded-full bg-indigo-500/75"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ol>
            )}
          </CardContent>
        </Card>

        {/* Top Albums */}
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Top Albums</CardTitle>
              <CardDescription>Click to filter listens</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {firstPage.topAlbums.length === 0 ? (
              <p className="text-sm text-muted-foreground">No data yet.</p>
            ) : (
              <ol className="space-y-1.5">
                {firstPage.topAlbums.slice(0, 8).map((album, idx) => {
                  const pct = Math.max(
                    6,
                    Math.round((album.plays / maxAlbumPlays) * 100),
                  );
                  const isSelected =
                    activeAlbum.toLowerCase() === album.name.toLowerCase();
                  return (
                    <li key={`${album.artistName}-${album.name}`}>
                      <button
                        type="button"
                        onClick={() =>
                          toggleAlbumFilter(album.name, album.artistName)
                        }
                        className={cn(
                          "w-full rounded-md px-2 py-1.5 -mx-2 text-left transition-colors cursor-pointer space-y-1.5",
                          isSelected
                            ? "bg-secondary text-foreground"
                            : "hover:bg-secondary/60",
                        )}
                      >
                        <div className="flex items-center gap-2.5 text-sm">
                          <span className="w-4 shrink-0 text-xs text-muted-foreground tabular-nums">
                            {idx + 1}.
                          </span>
                          <MediaPoster
                            src={album.artUrl}
                            alt={album.name}
                            kind="music"
                            size="2xs"
                            square
                          />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium text-foreground leading-snug">
                              {album.name}
                            </p>
                            <p className="truncate text-xs text-muted-foreground">
                              {album.artistName}
                            </p>
                          </div>
                          <span className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums">
                            {album.plays}
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-secondary overflow-hidden">
                          <div
                            className="h-full rounded-full bg-indigo-500/75"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ol>
            )}
          </CardContent>
        </Card>

        {/* Top Tracks */}
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Top Tracks</CardTitle>
              <CardDescription>Click to filter listens</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {firstPage.topTracks.length === 0 ? (
              <p className="text-sm text-muted-foreground">No data yet.</p>
            ) : (
              <ol className="space-y-1.5">
                {firstPage.topTracks.slice(0, 10).map((track, idx) => {
                  const pct = Math.max(
                    6,
                    Math.round((track.plays / maxTrackPlays) * 100),
                  );
                  const isSelected =
                    activeTrack.toLowerCase() === track.name.toLowerCase();
                  return (
                    <li key={`${track.artistName}-${track.name}-${idx}`}>
                      <button
                        type="button"
                        onClick={() =>
                          toggleTrackFilter(track.name, track.artistName)
                        }
                        className={cn(
                          "w-full rounded-md px-2 py-1.5 -mx-2 text-left transition-colors cursor-pointer space-y-1.5",
                          isSelected
                            ? "bg-secondary text-foreground"
                            : "hover:bg-secondary/60",
                        )}
                      >
                        <div className="flex items-center justify-between gap-2 text-sm">
                          <div className="flex items-baseline gap-2 min-w-0">
                            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                              {idx + 1}.
                            </span>
                            <div className="min-w-0">
                              <p className="truncate font-medium text-foreground leading-snug">
                                {track.name}
                              </p>
                              <p className="truncate text-xs text-muted-foreground">
                                {track.artistName}
                              </p>
                            </div>
                          </div>
                          <span className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums">
                            {track.plays}
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-secondary overflow-hidden">
                          <div
                            className="h-full rounded-full bg-indigo-500/75"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ol>
            )}
          </CardContent>
        </Card>
      </section>

      {/* Paginated Recent Listens (DiaryLedger visual rhythm + search/filter) */}
      <div ref={listensSectionRef}>
        <Card>
          <CardHeader className="flex-wrap gap-3">
            <div>
              <CardTitle>Recent Listens</CardTitle>
              <CardDescription>Chronological scrobble ledger</CardDescription>
            </div>
            <div className="search-field w-full sm:w-72">
              <HugeiconsIcon
                icon={Search01Icon}
                size={15}
                className="shrink-0"
              />
              <Input
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Search track, artist, or album…"
              />
              {searchText ? (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => {
                    setSearchText("");
                    updateSearch({ q: undefined });
                  }}
                  className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <HugeiconsIcon icon={Cancel01Icon} size={14} />
                </button>
              ) : null}
            </div>
          </CardHeader>

          <CardContent className="space-y-4">
            {activeArtist || activeAlbum || activeTrack ? (
              <div className="flex flex-wrap items-center gap-2 pb-1">
                {activeTrack ? (
                  <Badge variant="secondary" className="gap-1.5 pr-1.5">
                    Track: {activeTrack}
                    <button
                      type="button"
                      aria-label="Clear track filter"
                      onClick={() =>
                        updateSearch({
                          artist: undefined,
                          album: undefined,
                          track: undefined,
                        })
                      }
                      className="rounded hover:bg-card p-0.5 cursor-pointer"
                    >
                      <HugeiconsIcon icon={Cancel01Icon} size={12} />
                    </button>
                  </Badge>
                ) : activeAlbum ? (
                  <Badge variant="secondary" className="gap-1.5 pr-1.5">
                    Album: {activeAlbum}
                    <button
                      type="button"
                      aria-label="Clear album filter"
                      onClick={() =>
                        updateSearch({
                          artist: undefined,
                          album: undefined,
                          track: undefined,
                        })
                      }
                      className="rounded hover:bg-card p-0.5 cursor-pointer"
                    >
                      <HugeiconsIcon icon={Cancel01Icon} size={12} />
                    </button>
                  </Badge>
                ) : activeArtist ? (
                  <Badge variant="secondary" className="gap-1.5 pr-1.5">
                    Artist: {activeArtist}
                    <button
                      type="button"
                      aria-label="Clear artist filter"
                      onClick={() =>
                        updateSearch({
                          artist: undefined,
                          album: undefined,
                          track: undefined,
                        })
                      }
                      className="rounded hover:bg-card p-0.5 cursor-pointer"
                    >
                      <HugeiconsIcon icon={Cancel01Icon} size={12} />
                    </button>
                  </Badge>
                ) : null}
              </div>
            ) : null}

            {listensByDay.length === 0 ? (
              <Empty
                text={
                  hasListenFilter
                    ? "No listens match your current filter in this time range."
                    : "No listens recorded yet."
                }
                action={
                  hasListenFilter ? (
                    <Button
                      variant="outline"
                      onClick={() => {
                        setSearchText("");
                        updateSearch({
                          q: undefined,
                          artist: undefined,
                          album: undefined,
                          track: undefined,
                        });
                      }}
                    >
                      Clear Filters
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <div className="flex flex-col">
                {listensByDay.map((day) => (
                  <section
                    key={day.date}
                    className="mt-4 first:mt-0"
                    aria-label={formatLedgerDayHeading(day.date)}
                  >
                    <div className="mb-1.5 flex items-center gap-2.5">
                      <h3 className="shrink-0 text-[11px] font-semibold uppercase tracking-[0.04em] text-muted-foreground tabular-nums">
                        {formatLedgerDayHeading(day.date)}
                      </h3>
                      <div
                        className="h-px flex-1 bg-border/70"
                        aria-hidden="true"
                      />
                    </div>

                    <ul className="flex flex-col gap-0.5">
                      {day.listens.map((listen) => (
                        <li key={listen.id} className="relative pl-2.5">
                          <span
                            aria-hidden="true"
                            className={cn(
                              "pointer-events-none absolute left-0 top-1.5 bottom-1.5 w-[2.5px] rounded-full opacity-80",
                              MEDIA_KIND_COLORS.music.dot,
                            )}
                          />
                          <div className="flex items-center gap-2.5 rounded-md py-1.5 pl-1 -ml-1 pr-1.5 transition-colors hover:bg-secondary/60 min-w-0">
                            <MediaPoster
                              src={listen.artUrl}
                              alt={listen.albumName || listen.trackName}
                              kind="music"
                              size="2xs"
                              square
                            />
                            <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                              <span className="truncate text-sm font-medium text-foreground">
                                {listen.trackName}
                              </span>
                              <span className="truncate text-xs text-muted-foreground">
                                {listen.artistName}
                                {listen.albumName
                                  ? ` · ${listen.albumName}`
                                  : ""}
                              </span>
                            </div>
                            <span className="shrink-0 font-mono text-[11px] text-muted-foreground/80 tabular-nums">
                              {formatClockTime(listen.listenedAt)}
                            </span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}

                {musicQuery.hasNextPage ? (
                  <div className="flex justify-center pt-5">
                    <Button
                      variant="outline"
                      onClick={() => musicQuery.fetchNextPage()}
                      disabled={musicQuery.isFetchingNextPage}
                    >
                      {musicQuery.isFetchingNextPage
                        ? "Loading…"
                        : "Load More Listens"}
                    </Button>
                  </div>
                ) : null}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
