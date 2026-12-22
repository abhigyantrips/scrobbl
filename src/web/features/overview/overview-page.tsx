import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { HugeiconsIcon } from "@hugeicons/react";
import { Add01Icon, StarIcon } from "@hugeicons/core-free-icons";
import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Rectangle,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type {
  DailyActivityPoint,
  MediaItem,
  TimeRange,
} from "../../../shared/types";
import { fetchOverview } from "@/lib/api";
import {
  formatChartMinutes,
  formatClockTime,
  formatDuration,
  formatHoursCompact,
  formatLogUnit,
  formatShortDate,
  formatShortDateWithWeekday,
  MEDIA_KIND_COLORS,
} from "@/lib/format";
import { useQuickLog } from "@/lib/quick-log-context";
import { cn } from "@/lib/utils";
import { Empty } from "@/components/empty";
import { KindIcon, MediaPoster } from "@/components/media-poster";
import { NowPlayingStrip } from "@/components/now-playing-bar";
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

const STACK_ORDER = ["movie", "tv", "anime", "game", "book", "music"] as const;
type StackKey = (typeof STACK_ORDER)[number];

function createStackedBarShape(seriesKey: StackKey) {
  return function StackedBarShape(props: {
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    fill?: string;
    payload?: DailyActivityPoint;
  }) {
    const { x, y, width, height, fill, payload } = props;
    if (!height || height <= 0 || !width || width <= 0) return null;

    let topKey: StackKey | null = null;
    if (payload) {
      for (const k of STACK_ORDER) {
        if ((payload[k] ?? 0) > 0) topKey = k;
      }
    }
    const isTop = topKey === seriesKey;

    return (
      <Rectangle
        x={x}
        y={y}
        width={width}
        height={height}
        fill={fill}
        radius={isTop ? [3, 3, 0, 0] : [0, 0, 0, 0]}
      />
    );
  };
}

const STACKED_BAR_SHAPES: Record<
  StackKey,
  ReturnType<typeof createStackedBarShape>
> = {
  movie: createStackedBarShape("movie"),
  tv: createStackedBarShape("tv"),
  anime: createStackedBarShape("anime"),
  game: createStackedBarShape("game"),
  book: createStackedBarShape("book"),
  music: createStackedBarShape("music"),
};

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
    <div className="rounded-lg border border-border bg-card px-3.5 py-2.5 text-sm space-y-2 min-w-44">
      <p className="font-medium text-foreground">
        {formatShortDateWithWeekday(String(label ?? ""))}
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
                <span className="inline-flex items-center gap-2 text-muted-foreground">
                  <span
                    className="h-2.5 w-2.5 rounded-xs shrink-0"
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
            <div className="flex items-center justify-between gap-4 border-t border-border pt-1.5 text-foreground font-medium">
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

  const { data, isLoading, isFetching, isPlaceholderData, error } = useQuery({
    queryKey: ["overview", range],
    queryFn: () => fetchOverview(range),
    placeholderData: keepPreviousData,
  });

  const isRangeLoading = isPlaceholderData && isFetching;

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
    return <div className="page-shell loading-state">Loading overview…</div>;
  }

  if (error || !data) {
    return (
      <main className="page-shell">
        <div className="error-banner" role="alert">
          {error instanceof Error ? error.message : "Failed to load overview"}
        </div>
      </main>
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
    <main className="page-shell space-y-6">
      {/* Header + Range switcher */}
      <section className="page-heading">
        <div>
          <h1>{data.profile.displayName}</h1>
          <p>
            {data.profile.bio || "Personal consumption diary & listening hub"}
          </p>
        </div>
        <RangeSwitcher
          value={range}
          onChange={setRange}
          loading={isRangeLoading}
        />
      </section>

      <div
        className={cn(
          "space-y-6 transition-opacity duration-150",
          isRangeLoading && "opacity-75",
        )}
      >

      {/* Live Now Playing (desktop only — mobile shows it in the sidebar) */}
      <NowPlayingStrip
        music={data.nowPlaying}
        game={data.gameNowPlaying}
        className="hidden md:flex"
      />

      {/* 6-metric KPI Strip */}
      <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
        {kpiCards.map((kpi) => (
          <Card key={kpi.key} size="sm" className="justify-between gap-3">
            <div className="flex items-center justify-between gap-2 text-sm text-foreground">
              <span className="truncate">{kpi.label}</span>
              <span
                className={cn(
                  "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border",
                  MEDIA_KIND_COLORS[kpi.key].badge,
                )}
              >
                <KindIcon kind={kpi.key} size={14} />
              </span>
            </div>
            <div className="space-y-1">
              <div className="text-3xl font-normal tracking-[-0.03em] leading-tight text-foreground tabular-nums">
                {kpi.value}
              </div>
              <div className="text-sm text-muted-foreground tabular-nums truncate">
                {kpi.sub}
              </div>
            </div>
          </Card>
        ))}
      </section>

      {/* Stacked Daily Activity Chart */}
      <Card className="gap-6 [--card-spacing:24px]">
        <CardHeader className="flex-wrap items-start">
          <div>
            <CardTitle>Daily Activity</CardTitle>
            <CardDescription>Time spent across media</CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-sm text-muted-foreground">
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
              <span key={k} className="inline-flex items-center gap-2">
                <span
                  className={cn("h-2.5 w-2.5 rounded-xs", MEDIA_KIND_COLORS[k].dot)}
                />
                {label}
              </span>
            ))}
          </div>
        </CardHeader>
        <CardContent>
          {data.dailyActivity.length === 0 ? (
            <Empty text="No activity logged in this window yet." />
          ) : (
            <div className="chart-frame">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={data.dailyActivity}
                  margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
                >
                  <CartesianGrid
                    vertical={false}
                    stroke="var(--border)"
                  />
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
                    width={48}
                    tickFormatter={formatChartMinutes}
                    tick={{ fontSize: "var(--text-sm)", fill: "var(--muted-foreground)" }}
                    axisLine={false}
                    tickLine={false}
                    tickMargin={8}
                  />
                  <Tooltip
                    cursor={{ fill: "var(--foreground)", fillOpacity: 0.05 }}
                    content={(props) => (
                      <DailyActivityTooltip
                        active={props.active}
                        label={props.label}
                        payload={
                          props.payload as
                            | ReadonlyArray<ActivityTooltipEntry>
                            | undefined
                        }
                      />
                    )}
                  />
                  <Bar
                    dataKey="movie"
                    name="Movies"
                    stackId="a"
                    fill={MEDIA_KIND_COLORS.movie.chart}
                    shape={STACKED_BAR_SHAPES.movie}
                  />
                  <Bar
                    dataKey="tv"
                    name="TV"
                    stackId="a"
                    fill={MEDIA_KIND_COLORS.tv.chart}
                    shape={STACKED_BAR_SHAPES.tv}
                  />
                  <Bar
                    dataKey="anime"
                    name="Anime"
                    stackId="a"
                    fill={MEDIA_KIND_COLORS.anime.chart}
                    shape={STACKED_BAR_SHAPES.anime}
                  />
                  <Bar
                    dataKey="game"
                    name="Games"
                    stackId="a"
                    fill={MEDIA_KIND_COLORS.game.chart}
                    shape={STACKED_BAR_SHAPES.game}
                  />
                  <Bar
                    dataKey="book"
                    name="Books"
                    stackId="a"
                    fill={MEDIA_KIND_COLORS.book.chart}
                    shape={STACKED_BAR_SHAPES.book}
                  />
                  <Bar
                    dataKey="music"
                    name="Music"
                    stackId="a"
                    fill={MEDIA_KIND_COLORS.music.chart}
                    shape={STACKED_BAR_SHAPES.music}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Bento Highlights Grid */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Recent Diary */}
        <Card className="lg:col-span-7">
          <CardHeader>
            <div>
              <CardTitle>Recent Diary</CardTitle>
              <CardDescription>Latest logged consumption</CardDescription>
            </div>
            <Link
              to="/diary"
              className="text-sm font-medium text-muted-foreground hover:text-foreground"
            >
              View full diary →
            </Link>
          </CardHeader>
          <CardContent>
            {data.recentLogs.length === 0 ? (
              <Empty
                text="No diary entries yet."
                action={
                  <Button size="sm" onClick={() => openQuickLog()}>
                    <HugeiconsIcon icon={Add01Icon} size={15} />
                    Log your first entry
                  </Button>
                }
              />
            ) : (
              <ul className="divide-y divide-border">
                {data.recentLogs.slice(0, 8).map((entry) => (
                  <li
                    key={entry.id}
                    className="flex items-center gap-3.5 py-3 first:pt-0 last:pb-0"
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
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2">
                        <Link
                          to="/item/$id"
                          params={{ id: entry.itemId }}
                          className="truncate text-sm font-medium text-foreground hover:underline"
                        >
                          {entry.item.title}
                        </Link>
                        {entry.rating != null ? (
                          <span className="inline-flex items-center gap-1 text-sm font-medium text-amber-600 dark:text-amber-400 tabular-nums shrink-0">
                            <HugeiconsIcon icon={StarIcon} size={13} />
                            {entry.rating}
                          </span>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge className={MEDIA_KIND_COLORS[entry.kind].badge}>
                          {formatLogUnit(entry)}
                        </Badge>
                        <span className="text-sm text-muted-foreground tabular-nums">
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
            <div>
              <CardTitle>Top Games</CardTitle>
              <CardDescription>Hours played in this range</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {data.topGames.length === 0 ? (
              <Empty text="No game sessions logged in this range." />
            ) : (
              <ul className="space-y-4">
                {data.topGames.slice(0, 6).map((game) => {
                  const pct = Math.max(
                    6,
                    Math.round((game.totalMinutes / maxGameMinutes) * 100),
                  );
                  return (
                    <li key={game.item.id} className="space-y-2">
                      <div className="flex items-center justify-between gap-2 text-sm">
                        <Link
                          to="/item/$id"
                          params={{ id: game.item.id }}
                          className="truncate font-medium text-foreground hover:underline"
                        >
                          {game.item.title}
                        </Link>
                        <span className="shrink-0 text-sm text-muted-foreground tabular-nums">
                          {formatDuration(game.totalMinutes)} · {game.sessions}x
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-secondary overflow-hidden">
                        <div
                          className="h-full rounded-full bg-emerald-500/85"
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
            <div>
              <CardTitle>Music Snapshot</CardTitle>
              <CardDescription>Top artists & latest scrobbles</CardDescription>
            </div>
            <Link
              to="/music"
              className="text-sm font-medium text-muted-foreground hover:text-foreground"
            >
              Open music →
            </Link>
          </CardHeader>
          <CardContent>
            {data.musicSnapshot.recentListens.length === 0 &&
            data.musicSnapshot.topArtists.length === 0 ? (
              <Empty
                text="No scrobbles yet. Connect a ListenBrainz scrobbler or import Spotify history in Settings."
                action={
                  <Link
                    to="/settings"
                    className="text-sm font-medium underline text-foreground"
                  >
                    Open Settings
                  </Link>
                }
              />
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                <div className="space-y-3">
                  <h3 className="text-sm font-medium text-muted-foreground">
                    Top Artists
                  </h3>
                  <ol className="space-y-2">
                    {data.musicSnapshot.topArtists.slice(0, 5).map((a, idx) => (
                      <li
                        key={a.name}
                        className="flex items-center justify-between gap-2 text-sm"
                      >
                        <span className="truncate text-foreground">
                          <span className="text-muted-foreground mr-2 tabular-nums">
                            {idx + 1}.
                          </span>
                          {a.name}
                        </span>
                        <span className="text-sm text-muted-foreground tabular-nums shrink-0">
                          {a.plays}
                        </span>
                      </li>
                    ))}
                  </ol>
                </div>

                <div className="space-y-3">
                  <h3 className="text-sm font-medium text-muted-foreground">
                    Latest Scrobbles
                  </h3>
                  <ul className="space-y-2.5">
                    {data.musicSnapshot.recentListens
                      .slice(0, 5)
                      .map((listen) => (
                        <li
                          key={listen.id}
                          className="flex items-center justify-between gap-2 text-sm"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-medium text-foreground leading-snug">
                              {listen.trackName}
                            </p>
                            <p className="truncate text-sm text-muted-foreground">
                              {listen.artistName}
                            </p>
                          </div>
                          <span className="shrink-0 text-sm text-muted-foreground tabular-nums">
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
            <div>
              <CardTitle>Recently Watched & Read</CardTitle>
              <CardDescription>Recent posters from your diary</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {recentPosters.length === 0 ? (
              <Empty text="Movies, shows, anime, and books you log will appear here." />
            ) : (
              <div className="grid grid-cols-4 gap-3">
                {recentPosters.map((item) => (
                  <Link
                    key={item.id}
                    to="/item/$id"
                    params={{ id: item.id }}
                    className="group space-y-1.5 min-w-0 hover:no-underline"
                    title={item.title}
                  >
                    <MediaPoster
                      src={item.posterUrl}
                      alt={item.title}
                      kind={item.kind}
                      size="md"
                      className="w-full h-auto aspect-[2/3] group-hover:opacity-90 transition-opacity"
                    />
                    <p className="truncate text-sm text-muted-foreground group-hover:text-foreground">
                      {item.title}
                    </p>
                  </Link>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </section>
      </div>
    </main>
  );
}
