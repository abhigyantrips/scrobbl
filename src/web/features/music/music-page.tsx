import { useInfiniteQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { HugeiconsIcon } from "@hugeicons/react";
import { MusicNote01Icon } from "@hugeicons/core-free-icons";
import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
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
  MEDIA_KIND_COLORS,
} from "@/lib/format";
import { MediaPoster } from "@/components/media-poster";
import { RangeSwitcher } from "@/components/range-switcher";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export function MusicPage() {
  const [range, setRange] = useState<TimeRange>("30d");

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
  });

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
    return (
      <div className="mx-auto max-w-6xl px-4 sm:px-6 py-10 text-sm text-muted-foreground">
        Loading music…
      </div>
    );
  }

  if (musicQuery.error || !firstPage) {
    return (
      <div className="mx-auto max-w-6xl px-4 sm:px-6 py-10 text-sm text-destructive">
        {musicQuery.error instanceof Error
          ? musicQuery.error.message
          : "Failed to load music"}
      </div>
    );
  }

  return (
    <main className="mx-auto max-w-6xl px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-serif text-2xl font-medium tracking-tight">
            Music
          </h1>
          <p className="text-sm text-muted-foreground tabular-nums">
            {firstPage.totalListens.toLocaleString()} scrobbles · ~
            {formatHoursCompact(firstPage.estimatedMinutes)} listened
          </p>
        </div>
        <RangeSwitcher value={range} onChange={setRange} />
      </div>

      {/* Live Now Playing Hero */}
      {firstPage.nowPlaying ? (
        <Card className="p-4 sm:p-5 bg-gradient-to-r from-indigo-500/8 via-card to-card border-indigo-500/20">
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
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                <span className="h-2 w-2 rounded-full bg-indigo-500 animate-pulse" />
                <HugeiconsIcon icon={MusicNote01Icon} size={13} />
                Now Playing
              </div>
              <p className="font-serif text-xl sm:text-2xl font-medium truncate">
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
      <Card>
        <CardHeader>
          <CardTitle>Scrobbles per Day</CardTitle>
        </CardHeader>
        <CardContent>
          {firstPage.dailyListens.length === 0 ? (
            <div className="h-44 flex flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
              <p>No music scrobbles recorded in this window.</p>
              <Link to="/settings" className="underline text-foreground text-xs">
                Set up a scrobble token or import Spotify history →
              </Link>
            </div>
          ) : (
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={firstPage.dailyListens}
                  margin={{ top: 8, right: 8, left: -24, bottom: 0 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    vertical={false}
                    stroke="var(--border)"
                  />
                  <XAxis
                    dataKey="date"
                    tickFormatter={formatShortDate}
                    tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                    axisLine={false}
                    tickLine={false}
                    minTickGap={24}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    labelFormatter={(label) => formatShortDate(String(label))}
                    contentStyle={{
                      backgroundColor: "var(--card)",
                      borderColor: "var(--border)",
                      borderRadius: "0.5rem",
                      fontSize: "12px",
                    }}
                  />
                  <Bar
                    dataKey="plays"
                    name="Scrobbles"
                    fill={MEDIA_KIND_COLORS.music.chart}
                    radius={[3, 3, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>

      {/* 3-column Top Artists, Albums, Tracks */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <Card>
          <CardHeader>
            <CardTitle>Top Artists</CardTitle>
          </CardHeader>
          <CardContent>
            {firstPage.topArtists.length === 0 ? (
              <p className="text-sm text-muted-foreground">No data yet.</p>
            ) : (
              <ol className="space-y-2">
                {firstPage.topArtists.slice(0, 10).map((artist, idx) => (
                  <li
                    key={artist.name}
                    className="flex items-center justify-between gap-2 text-sm"
                  >
                    <span className="truncate">
                      <span className="text-xs text-muted-foreground mr-2 tabular-nums">
                        {idx + 1}.
                      </span>
                      {artist.name}
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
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
            <CardTitle>Top Albums</CardTitle>
          </CardHeader>
          <CardContent>
            {firstPage.topAlbums.length === 0 ? (
              <p className="text-sm text-muted-foreground">No data yet.</p>
            ) : (
              <ol className="space-y-2.5">
                {firstPage.topAlbums.slice(0, 8).map((album) => (
                  <li
                    key={`${album.artistName}-${album.name}`}
                    className="flex items-center gap-2.5 text-sm"
                  >
                    <MediaPoster
                      src={album.artUrl}
                      alt={album.name}
                      kind="music"
                      size="xs"
                      square
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium leading-tight">
                        {album.name}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {album.artistName}
                      </p>
                    </div>
                    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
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
            <CardTitle>Top Tracks</CardTitle>
          </CardHeader>
          <CardContent>
            {firstPage.topTracks.length === 0 ? (
              <p className="text-sm text-muted-foreground">No data yet.</p>
            ) : (
              <ol className="space-y-2">
                {firstPage.topTracks.slice(0, 10).map((track, idx) => (
                  <li
                    key={`${track.artistName}-${track.name}-${idx}`}
                    className="flex items-center justify-between gap-2 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium leading-tight">
                        {track.name}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {track.artistName}
                      </p>
                    </div>
                    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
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
          <CardTitle>Recent Listens</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          {listensByDay.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No listens recorded yet.
            </p>
          ) : (
            <>
              {listensByDay.map((day) => (
                <div key={day.date} className="space-y-2">
                  <h3 className="font-serif text-xs font-medium text-muted-foreground border-b pb-1 tabular-nums">
                    {formatDiaryDayHeading(day.date)}
                  </h3>
                  <ul className="divide-y">
                    {day.listens.map((listen) => (
                      <li
                        key={listen.id}
                        className="flex items-center gap-3 py-2 first:pt-0 last:pb-0"
                      >
                        <MediaPoster
                          src={listen.artUrl}
                          alt={listen.albumName || listen.trackName}
                          kind="music"
                          size="xs"
                          square
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium leading-tight">
                            {listen.trackName}
                          </p>
                          <p className="truncate text-xs text-muted-foreground">
                            {listen.artistName}
                            {listen.albumName ? ` · ${listen.albumName}` : ""}
                          </p>
                        </div>
                        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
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
