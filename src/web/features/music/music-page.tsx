import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { HugeiconsIcon } from "@hugeicons/react";
import { MusicNote01Icon, Settings02Icon } from "@hugeicons/core-free-icons";
import { useMemo } from "react";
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
import { fetchMusic } from "@/lib/api";
import {
  formatClockTime,
  formatDiaryDayHeading,
  formatHoursCompact,
  formatShortDate,
  formatShortDateWithWeekday,
  MEDIA_KIND_COLORS,
} from "@/lib/format";
import { Empty } from "@/components/empty";
import { MediaPoster } from "@/components/media-poster";
import { PageLink } from "@/components/page-link";
import { RangeSwitcher } from "@/components/range-switcher";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

const matchByDate = matchByDataKey("date");

export function MusicPage() {
  const search = useSearch({ from: "/music" });
  const navigate = useNavigate({ from: "/music" });
  const range: TimeRange = search.range ?? "30d";
  const setRange = (next: TimeRange) => {
    void navigate({
      search: (prev) => ({
        ...prev,
        range: next === "30d" ? undefined : next,
      }),
      replace: true,
    });
  };

  const musicQuery = useInfiniteQuery({
    queryKey: ["music", range],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      fetchMusic({
        range,
        cursor: pageParam,
        limit: 50,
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

  if (musicQuery.isLoading) {
    return <div className="page-shell loading-state">Loading music…</div>;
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
              <div className="flex items-center gap-2 text-sm font-medium text-indigo-600 dark:text-indigo-400">
                <span className="h-2 w-2 rounded-full bg-indigo-500 animate-pulse" />
                <HugeiconsIcon icon={MusicNote01Icon} size={15} />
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
                  Set up scrobbling or import history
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
                    tick={{ fontSize: "var(--text-sm)", fill: "var(--muted-foreground)" }}
                    axisLine={false}
                    tickLine={false}
                    tickMargin={10}
                    minTickGap={32}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: "var(--text-sm)", fill: "var(--muted-foreground)" }}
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

      {/* 3-column Top Artists, Albums, Tracks */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Top Artists</CardTitle>
              <CardDescription>Most played artists</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {firstPage.topArtists.length === 0 ? (
              <p className="text-sm text-muted-foreground">No data yet.</p>
            ) : (
              <ol className="space-y-2.5">
                {firstPage.topArtists.slice(0, 10).map((artist, idx) => (
                  <li
                    key={artist.name}
                    className="flex items-center justify-between gap-2 text-sm"
                  >
                    <span className="truncate text-foreground">
                      <span className="text-muted-foreground mr-2 tabular-nums">
                        {idx + 1}.
                      </span>
                      {artist.name}
                    </span>
                    <span className="shrink-0 text-sm text-muted-foreground tabular-nums">
                      {artist.plays}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardTitle>Top Albums</CardTitle>
              <CardDescription>Most played releases</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {firstPage.topAlbums.length === 0 ? (
              <p className="text-sm text-muted-foreground">No data yet.</p>
            ) : (
              <ol className="space-y-3">
                {firstPage.topAlbums.slice(0, 8).map((album) => (
                  <li
                    key={`${album.artistName}-${album.name}`}
                    className="flex items-center gap-3 text-sm"
                  >
                    <MediaPoster
                      src={album.artUrl}
                      alt={album.name}
                      kind="music"
                      size="xs"
                      square
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-foreground leading-snug">
                        {album.name}
                      </p>
                      <p className="truncate text-sm text-muted-foreground">
                        {album.artistName}
                      </p>
                    </div>
                    <span className="shrink-0 text-sm text-muted-foreground tabular-nums">
                      {album.plays}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardTitle>Top Tracks</CardTitle>
              <CardDescription>Most played songs</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {firstPage.topTracks.length === 0 ? (
              <p className="text-sm text-muted-foreground">No data yet.</p>
            ) : (
              <ol className="space-y-2.5">
                {firstPage.topTracks.slice(0, 10).map((track, idx) => (
                  <li
                    key={`${track.artistName}-${track.name}-${idx}`}
                    className="flex items-center justify-between gap-2 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-foreground leading-snug">
                        {track.name}
                      </p>
                      <p className="truncate text-sm text-muted-foreground">
                        {track.artistName}
                      </p>
                    </div>
                    <span className="shrink-0 text-sm text-muted-foreground tabular-nums">
                      {track.plays}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>
      </section>

      {/* Paginated Recent Listens grouped by day */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Recent Listens</CardTitle>
            <CardDescription>Chronological scrobble feed</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          {listensByDay.length === 0 ? (
            <Empty text="No listens recorded yet." />
          ) : (
            <>
              {listensByDay.map((day) => (
                <div key={day.date} className="space-y-3">
                  <h3 className="text-sm font-semibold text-muted-foreground border-b border-border pb-2 tabular-nums">
                    {formatDiaryDayHeading(day.date)}
                  </h3>
                  <ul className="divide-y divide-border">
                    {day.listens.map((listen) => (
                      <li
                        key={listen.id}
                        className="flex items-center gap-3.5 py-2.5 first:pt-0 last:pb-0"
                      >
                        <MediaPoster
                          src={listen.artUrl}
                          alt={listen.albumName || listen.trackName}
                          kind="music"
                          size="xs"
                          square
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-foreground leading-snug">
                            {listen.trackName}
                          </p>
                          <p className="truncate text-sm text-muted-foreground">
                            {listen.artistName}
                            {listen.albumName ? ` · ${listen.albumName}` : ""}
                          </p>
                        </div>
                        <span className="shrink-0 text-sm text-muted-foreground tabular-nums">
                          {formatClockTime(listen.listenedAt)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}

              {musicQuery.hasNextPage ? (
                <div className="flex justify-center pt-2">
                  <Button
                    variant="outline"
                    onClick={() => musicQuery.fetchNextPage()}
                    disabled={musicQuery.isFetchingNextPage}
                  >
                    {musicQuery.isFetchingNextPage
                      ? "Loading…"
                      : "Load more listens"}
                  </Button>
                </div>
              ) : null}
            </>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
