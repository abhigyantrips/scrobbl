import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { HugeiconsIcon } from "@hugeicons/react";
import { Add01Icon, StarIcon } from "@hugeicons/core-free-icons";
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
import type { MediaItem, TimeRange } from "../../../shared/types";
import { fetchOverview } from "@/lib/api";
import {
  formatChartMinutes,
  formatClockTime,
  formatDuration,
  formatHoursCompact,
  formatLogUnit,
  formatShortDate,
  MEDIA_KIND_COLORS,
} from "@/lib/format";
import { useQuickLog } from "@/lib/quick-log-context";
import { cn } from "@/lib/utils";
import { KindIcon, MediaPoster } from "@/components/media-poster";
import { NowPlayingStrip } from "@/components/now-playing-bar";
import { RangeSwitcher } from "@/components/range-switcher";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

type ActivityTooltipEntry = {
  dataKey?: string | number;
  name?: string | number;
  value?: number | string;
  color?: string;
};

function DailyActivityTooltip({
  active,
  label,
  payload,
}: {
  active?: boolean;
  label?: string | number;
  payload?: ReadonlyArray<ActivityTooltipEntry>;
}) {
  if (!active || !payload) return null;

  const entries = payload
    .map((entry) => ({
      key: String(entry.dataKey ?? entry.name ?? ""),
      name: String(entry.name ?? ""),
      minutes: Math.round(Number(entry.value ?? 0)),
      color: entry.color,
    }))
    .filter((entry) => entry.minutes > 0);

  const totalMinutes = entries.reduce((sum, entry) => sum + entry.minutes, 0);

  return (
    <div className="rounded-lg border bg-card px-3 py-2 text-xs shadow-md space-y-1.5 min-w-36">
      <p className="font-medium text-foreground">
        {formatShortDate(String(label ?? ""))}
      </p>
      {entries.length === 0 ? (
        <p className="text-muted-foreground">No activity</p>
      ) : (
        <>
          <ul className="space-y-1">
            {entries.map((entry) => (
              <li
                key={entry.key}
                className="flex items-center justify-between gap-4"
              >
                <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                  <span
                    className="h-2 w-2 rounded-full shrink-0"
                    style={{ backgroundColor: entry.color }}
                  />
                  {entry.name}
                </span>
                <span className="font-medium text-foreground tabular-nums">
                  {formatDuration(entry.minutes)}
                </span>
              </li>
            ))}
          </ul>
          {entries.length > 1 ? (
            <div className="flex items-center justify-between gap-4 border-t pt-1 text-foreground font-medium">
              <span>Total</span>
              <span className="tabular-nums">{formatDuration(totalMinutes)}</span>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

export function OverviewPage() {
  const [range, setRange] = useState<TimeRange>("30d");
  const { openQuickLog } = useQuickLog();

  const { data, isLoading, error } = useQuery({
    queryKey: ["overview", range],
    queryFn: () => fetchOverview(range),
  });

  const recentPosters = useMemo(() => {
    if (!data) return [] as MediaItem[];
    const seen = new Set<string>();
    const list: MediaItem[] = [];
    for (const entry of data.recentLogs) {
      if (entry.kind === "game") continue;
      if (seen.has(entry.item.id)) continue;
      seen.add(entry.item.id);
      list.push(entry.item);
      if (list.length >= 8) break;
    }
    return list;
  }, [data]);

  if (isLoading) {
    return (
      <div className="mx-auto max-w-6xl px-4 sm:px-6 py-10 text-sm text-muted-foreground">
        Loading overview…
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="mx-auto max-w-6xl px-4 sm:px-6 py-10 text-sm text-destructive">
        {error instanceof Error ? error.message : "Failed to load overview"}
      </div>
    );
  }

  const maxGameMinutes = data.topGames[0]?.totalMinutes || 1;
  const kpiCards = [
    {
      key: "movie" as const,
      label: "Movies",
      value: String(data.kpis.movies.count),
      sub:
        data.kpis.movies.totalMinutes > 0
          ? formatHoursCompact(data.kpis.movies.totalMinutes)
          : "0h watched",
    },
    {
      key: "tv" as const,
      label: "TV Episodes",
      value: String(data.kpis.tv.episodes),
      sub: `${data.kpis.tv.totalMinutes > 0 ? `${formatHoursCompact(data.kpis.tv.totalMinutes)} · ` : ""}${data.kpis.tv.logCount} ${data.kpis.tv.logCount === 1 ? "log" : "logs"}`,
    },
    {
      key: "anime" as const,
      label: "Anime Episodes",
      value: String(data.kpis.anime.episodes),
      sub: `${data.kpis.anime.totalMinutes > 0 ? `${formatHoursCompact(data.kpis.anime.totalMinutes)} · ` : ""}${data.kpis.anime.logCount} ${data.kpis.anime.logCount === 1 ? "log" : "logs"}`,
    },
    {
      key: "game" as const,
      label: "Games Played",
      value: formatHoursCompact(data.kpis.games.totalMinutes),
      sub: `${data.kpis.games.sessions} ${data.kpis.games.sessions === 1 ? "session" : "sessions"}`,
    },
    {
      key: "book" as const,
      label: "Pages Read",
      value: data.kpis.books.pagesRead.toLocaleString(),
      sub: `${data.kpis.books.logCount} ${data.kpis.books.logCount === 1 ? "session" : "sessions"}`,
    },
    {
      key: "music" as const,
      label: "Music Scrobbles",
      value: data.kpis.music.scrobbles.toLocaleString(),
      sub:
        data.kpis.music.estimatedMinutes > 0
          ? `~${formatHoursCompact(data.kpis.music.estimatedMinutes)}`
          : "0h listened",
    },
  ];

  return (
    <main className="mx-auto max-w-6xl px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      {/* Header + Range switcher */}
      <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-serif text-2xl sm:text-3xl font-medium tracking-tight">
            {data.profile.displayName}
          </h1>
          {data.profile.bio ? (
            <p className="text-sm text-muted-foreground">{data.profile.bio}</p>
          ) : (
            <p className="text-sm text-muted-foreground">
              Personal consumption diary & listening hub
            </p>
          )}
        </div>
        <RangeSwitcher value={range} onChange={setRange} />
      </section>

      {/* Live Now Playing */}
      <NowPlayingStrip
        music={data.nowPlaying}
        game={data.gameNowPlaying}
      />

      {/* 6-metric KPI Strip */}
      <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {kpiCards.map((kpi) => (
          <Card key={kpi.key} className="p-4 space-y-2">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>{kpi.label}</span>
              <span
                className={cn(
                  "inline-flex h-6 w-6 items-center justify-center rounded-md border",
                  MEDIA_KIND_COLORS[kpi.key].badge,
                )}
              >
                <KindIcon kind={kpi.key} size={13} />
              </span>
            </div>
            <div className="text-2xl font-semibold tracking-tight tabular-nums">
              {kpi.value}
            </div>
            <div className="text-xs text-muted-foreground tabular-nums">
              {kpi.sub}
            </div>
          </Card>
        ))}
      </section>

      {/* Stacked Daily Activity Chart */}
      <Card>
        <CardHeader className="flex-wrap">
          <div className="flex items-baseline gap-2">
            <CardTitle>Daily Activity</CardTitle>
            <span className="text-xs text-muted-foreground">Time spent</span>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
            {(
              [
                ["movie", "Movie"],
                ["tv", "TV"],
                ["anime", "Anime"],
                ["game", "Game"],
                ["book", "Book"],
                ["music", "Music"],
              ] as const
            ).map(([k, label]) => (
              <span key={k} className="inline-flex items-center gap-1.5">
                <span
                  className={cn("h-2 w-2 rounded-full", MEDIA_KIND_COLORS[k].dot)}
                />
                {label}
              </span>
            ))}
          </div>
        </CardHeader>
        <CardContent>
          {data.dailyActivity.length === 0 ? (
            <div className="h-48 flex items-center justify-center text-sm text-muted-foreground">
              No activity logged in this window yet.
            </div>
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={data.dailyActivity}
                  margin={{ top: 8, right: 8, left: -8, bottom: 0 }}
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
                    width={44}
                    tickFormatter={formatChartMinutes}
                    tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    content={(props) => (
                      <DailyActivityTooltip
                        active={props.active}
                        label={props.label}
                        payload={props.payload as ReadonlyArray<ActivityTooltipEntry> | undefined}
                      />
                    )}
                  />
                  <Bar
                    dataKey="movie"
                    name="Movies"
                    stackId="a"
                    fill={MEDIA_KIND_COLORS.movie.chart}
                  />
                  <Bar
                    dataKey="tv"
                    name="TV"
                    stackId="a"
                    fill={MEDIA_KIND_COLORS.tv.chart}
                  />
                  <Bar
                    dataKey="anime"
                    name="Anime"
                    stackId="a"
                    fill={MEDIA_KIND_COLORS.anime.chart}
                  />
                  <Bar
                    dataKey="game"
                    name="Games"
                    stackId="a"
                    fill={MEDIA_KIND_COLORS.game.chart}
                  />
                  <Bar
                    dataKey="book"
                    name="Books"
                    stackId="a"
                    fill={MEDIA_KIND_COLORS.book.chart}
                  />
                  <Bar
                    dataKey="music"
                    name="Music"
                    stackId="a"
                    fill={MEDIA_KIND_COLORS.music.chart}
                    radius={[2, 2, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Bento Highlights Grid */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Recent Diary */}
        <Card className="lg:col-span-7">
          <CardHeader>
            <CardTitle>Recent Diary</CardTitle>
            <Link
              to="/diary"
              className="text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              View full diary →
            </Link>
          </CardHeader>
          <CardContent>
            {data.recentLogs.length === 0 ? (
              <div className="py-8 text-center space-y-3">
                <p className="text-sm text-muted-foreground">
                  No diary entries yet.
                </p>
                <Button size="sm" onClick={() => openQuickLog()}>
                  <HugeiconsIcon icon={Add01Icon} size={14} />
                  Log your first entry
                </Button>
              </div>
            ) : (
              <ul className="divide-y">
                {data.recentLogs.slice(0, 8).map((entry) => (
                  <li
                    key={entry.id}
                    className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0"
                  >
                    <Link
                      to="/item/$id"
                      params={{ id: entry.itemId }}
                      className="shrink-0"
                    >
                      <MediaPoster
                        src={entry.item.posterUrl}
                        alt={entry.item.title}
                        kind={entry.kind}
                        size="xs"
                      />
                    </Link>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <Link
                          to="/item/$id"
                          params={{ id: entry.itemId }}
                          className="truncate text-sm font-medium hover:underline"
                        >
                          {entry.item.title}
                        </Link>
                        {entry.rating != null ? (
                          <span className="inline-flex items-center gap-0.5 text-xs font-medium text-amber-600 dark:text-amber-400 tabular-nums shrink-0">
                            <HugeiconsIcon icon={StarIcon} size={11} />
                            {entry.rating}
                          </span>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                        <Badge
                          className={cn(
                            "text-[11px] py-0 px-1.5",
                            MEDIA_KIND_COLORS[entry.kind].badge,
                          )}
                        >
                          {formatLogUnit(entry)}
                        </Badge>
                        <span className="text-xs text-muted-foreground tabular-nums">
                          {formatShortDate(entry.loggedDate)}
                        </span>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        {/* Top Games by hours */}
        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle>Top Games</CardTitle>
            <span className="text-xs text-muted-foreground">Hours played</span>
          </CardHeader>
          <CardContent>
            {data.topGames.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                No game sessions logged in this range.
              </p>
            ) : (
              <ul className="space-y-3">
                {data.topGames.slice(0, 6).map((game) => {
                  const pct = Math.max(
                    6,
                    Math.round((game.totalMinutes / maxGameMinutes) * 100),
                  );
                  return (
                    <li key={game.item.id} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-sm">
                        <Link
                          to="/item/$id"
                          params={{ id: game.item.id }}
                          className="truncate font-medium hover:underline"
                        >
                          {game.item.title}
                        </Link>
                        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                          {formatDuration(game.totalMinutes)} · {game.sessions}x
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
                        <div
                          className="h-full rounded-full bg-emerald-500/80"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        {/* Music Snapshot */}
        <Card className="lg:col-span-7">
          <CardHeader>
            <CardTitle>Music Snapshot</CardTitle>
            <Link
              to="/music"
              className="text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              Open music →
            </Link>
          </CardHeader>
          <CardContent>
            {data.musicSnapshot.recentListens.length === 0 &&
            data.musicSnapshot.topArtists.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                No scrobbles yet. Connect a ListenBrainz scrobbler or import
                Spotify history in{" "}
                <Link to="/settings" className="underline text-foreground">
                  Settings
                </Link>
                .
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <div className="space-y-2.5">
                  <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                    Top Artists
                  </h3>
                  <ol className="space-y-1.5">
                    {data.musicSnapshot.topArtists.slice(0, 5).map((a, idx) => (
                      <li
                        key={a.name}
                        className="flex items-center justify-between gap-2 text-sm"
                      >
                        <span className="truncate">
                          <span className="text-muted-foreground mr-2 tabular-nums">
                            {idx + 1}.
                          </span>
                          {a.name}
                        </span>
                        <span className="text-xs text-muted-foreground tabular-nums shrink-0">
                          {a.plays}
                        </span>
                      </li>
                    ))}
                  </ol>
                </div>

                <div className="space-y-2.5">
                  <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                    Latest Scrobbles
                  </h3>
                  <ul className="space-y-2">
                    {data.musicSnapshot.recentListens
                      .slice(0, 5)
                      .map((listen) => (
                        <li
                          key={listen.id}
                          className="flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium leading-tight">
                              {listen.trackName}
                            </p>
                            <p className="truncate text-muted-foreground">
                              {listen.artistName}
                            </p>
                          </div>
                          <span className="shrink-0 text-muted-foreground tabular-nums">
                            {formatClockTime(listen.listenedAt)}
                          </span>
                        </li>
                      ))}
                  </ul>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Recently Watched / Read Poster Strip */}
        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle>Recently Watched & Read</CardTitle>
          </CardHeader>
          <CardContent>
            {recentPosters.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                Movies, shows, anime, and books you log will appear here.
              </p>
            ) : (
              <div className="grid grid-cols-4 gap-2.5">
                {recentPosters.map((item) => (
                  <Link
                    key={item.id}
                    to="/item/$id"
                    params={{ id: item.id }}
                    className="group space-y-1 min-w-0"
                    title={item.title}
                  >
                    <MediaPoster
                      src={item.posterUrl}
                      alt={item.title}
                      kind={item.kind}
                      size="md"
                      className="w-full h-28 group-hover:opacity-90 transition-opacity"
                    />
                    <p className="truncate text-[11px] text-muted-foreground group-hover:text-foreground">
                      {item.title}
                    </p>
                  </Link>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
