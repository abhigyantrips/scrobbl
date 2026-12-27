import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { HugeiconsIcon } from "@hugeicons/react";
import { Add01Icon, Settings02Icon } from "@hugeicons/core-free-icons";
import { useMemo, type CSSProperties } from "react";
import {
  Bar,
  BarChart,
  BarStack,
  CartesianGrid,
  matchByDataKey,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { MediaItem, TimeRange } from "../../../shared/types";
import { fetchOverview } from "@/lib/api";
import { groupDayEntriesByItem } from "@/lib/diary-grouping";
import {
  formatChartMinutes,
  formatClockTime,
  formatDuration,
  formatHoursCompact,
  formatLogUnit,
  formatShortDate,
  formatShortDateWithWeekday,
  MEDIA_KIND_COLORS,
  TIME_RANGE_DESCRIPTIONS,
} from "@/lib/format";
import { KIND_TO_SLUG } from "@/lib/library-routes";
import { useQuickLog } from "@/lib/quick-log-context";
import { cn } from "@/lib/utils";
import { DiaryLedger, groupLogsByDate } from "@/components/diary-ledger";
import { Empty } from "@/components/empty";
import { KindIcon, MediaPoster } from "@/components/media-poster";
import { PageLink } from "@/components/page-link";
import { OverviewSkeleton } from "@/components/page-skeletons";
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

const MINUTE_TICK_STEPS_SMALL = [15, 30] as const;
const MINUTE_TICK_STEPS_HOURS = [
  60, 120, 180, 240, 300, 360, 480, 600, 720,
] as const;

function computeMinuteAxisTicks(
  days: ReadonlyArray<{
    movie: number;
    tv: number;
    anime: number;
    game: number;
    book: number;
    music: number;
  }>,
): { max: number; ticks: number[] } {
  let maxVal = 0;
  for (const d of days) {
    const total = d.movie + d.tv + d.anime + d.game + d.book + d.music;
    if (total > maxVal) maxVal = total;
  }
  if (maxVal <= 0) {
    return { max: 60, ticks: [0, 30, 60] };
  }

  const candidates =
    maxVal <= 60 ? MINUTE_TICK_STEPS_SMALL : MINUTE_TICK_STEPS_HOURS;
  const step: number =
    candidates.find((s) => Math.ceil(maxVal / s) <= 4) ??
    Math.max(60, Math.ceil(maxVal / (4 * 60)) * 60);
  const count = Math.max(1, Math.ceil(maxVal / step));
  const ticks: number[] = [];
  for (let i = 0; i <= count; i += 1) {
    ticks.push(i * step);
  }
  return { max: count * step, ticks };
}

export function OverviewPage() {
  const search = useSearch({ from: "/" });
  const navigate = useNavigate({ from: "/" });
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
  const { openQuickLog } = useQuickLog();

  const { data, isLoading, isFetching, isPlaceholderData, error } = useQuery({
    queryKey: ["overview", range],
    queryFn: () => fetchOverview(range),
    placeholderData: keepPreviousData,
  });

  const isRangeLoading = isPlaceholderData && isFetching;

  const recentDiaryDays = useMemo(() => {
    if (!data) return [];
    return groupLogsByDate(data.recentLogs.slice(0, 10));
  }, [data]);

  const activeQuickItems = useMemo(() => {
    if (!data) return [] as { item: MediaItem; lastUnit: string; lastDate: string }[];
    const seen = new Set<string>();
    const list: { item: MediaItem; lastUnit: string; lastDate: string }[] = [];
    for (const day of groupLogsByDate(data.recentLogs)) {
      for (const itemGroup of groupDayEntriesByItem(day.entries)) {
        const entry = itemGroup.entries[0];
        if (!entry) continue;
        if (entry.kind === "movie" && entry.progressPercent === 100) continue;
        if (seen.has(entry.item.id)) continue;
        seen.add(entry.item.id);
        list.push({
          item: entry.item,
          lastUnit: formatLogUnit(entry),
          lastDate: entry.loggedDate,
        });
        if (list.length >= 5) return list;
      }
    }
    return list;
  }, [data]);

  if (isLoading) {
    return <OverviewSkeleton />;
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
          : "0 Hrs watched",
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
      sub: `${data.kpis.games.sessions} ${data.kpis.games.sessions === 1 ? "Session" : "Sessions"}`,
    },
    {
      key: "book" as const,
      label: "Pages Read",
      value: data.kpis.books.pagesRead.toLocaleString(),
      sub: `${data.kpis.books.logCount} ${data.kpis.books.logCount === 1 ? "Session" : "Sessions"}`,
    },
    {
      key: "music" as const,
      label: "Music Scrobbles",
      value: data.kpis.music.scrobbles.toLocaleString(),
      sub:
        data.kpis.music.estimatedMinutes > 0
          ? `~${formatHoursCompact(data.kpis.music.estimatedMinutes)}`
          : "0 Hrs listened",
    },
  ];

  const totalLoggedMinutes =
    data.kpis.movies.totalMinutes +
    data.kpis.tv.totalMinutes +
    data.kpis.anime.totalMinutes +
    data.kpis.games.totalMinutes +
    data.kpis.music.estimatedMinutes;

  const totalLogEntries =
    data.kpis.movies.count +
    data.kpis.tv.logCount +
    data.kpis.anime.logCount +
    data.kpis.games.sessions +
    data.kpis.books.logCount;

  const overviewSubtitle =
    totalLoggedMinutes > 0
      ? `${TIME_RANGE_DESCRIPTIONS[range]} · ${formatHoursCompact(totalLoggedMinutes)} tracked`
      : totalLogEntries > 0
        ? `${TIME_RANGE_DESCRIPTIONS[range]} · ${totalLogEntries} ${totalLogEntries === 1 ? "entry" : "entries"}`
        : `${TIME_RANGE_DESCRIPTIONS[range]} · No activity recorded yet`;

  const activityYAxis = computeMinuteAxisTicks(data.dailyActivity);

  return (
    <main className="page-shell space-y-4 sm:space-y-6">
      {/* Header + Range switcher */}
      <section className="page-heading">
        <div>
          <h1>Overview</h1>
          <p className="tabular-nums">{overviewSubtitle}</p>
        </div>
        <RangeSwitcher
          value={range}
          onChange={setRange}
          loading={isRangeLoading}
        />
      </section>

      {/* 6-metric KPI Strip */}
      <section className="kpi-strip">
        {kpiCards.map((kpi) => {
          const accentVar = `var(--accent-${kpi.key})`;
          const kpiStyle = { "--kpi-accent": accentVar } as CSSProperties;
          const cellInner = (
            <>
              <div className="flex items-center justify-between gap-2 text-sm text-foreground">
                <span className="truncate">{kpi.label}</span>
                <span
                  className="inline-flex shrink-0 items-center justify-center"
                  style={{ color: accentVar }}
                >
                  <KindIcon kind={kpi.key} size={16} />
                </span>
              </div>
              <div className="space-y-0.5 sm:space-y-1">
                <div className="text-2xl sm:text-3xl font-normal tracking-[-0.03em] leading-tight text-foreground tabular-nums">
                  {kpi.value}
                </div>
                <div className="text-xs text-muted-foreground tabular-nums truncate">
                  {kpi.sub}
                </div>
              </div>
            </>
          );

          if (kpi.key === "music") {
            return (
              <Link
                key={kpi.key}
                to="/music"
                style={kpiStyle}
                className="kpi-cell hover:bg-secondary/45 hover:no-underline"
              >
                {cellInner}
              </Link>
            );
          }

          return (
            <Link
              key={kpi.key}
              to="/library/$kind"
              params={{ kind: KIND_TO_SLUG[kpi.key] }}
              style={kpiStyle}
              className="kpi-cell hover:bg-secondary/45 hover:no-underline"
            >
              {cellInner}
            </Link>
          );
        })}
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
                  margin={{ top: 12, right: 12, left: 0, bottom: 0 }}
                >
                  <CartesianGrid
                    vertical={false}
                    stroke="var(--border)"
                  />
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
                    width={68}
                    domain={[0, activityYAxis.max]}
                    ticks={activityYAxis.ticks}
                    tickFormatter={formatChartMinutes}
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
                  <BarStack stackId="a" radius={[3, 3, 0, 0]}>
                    <Bar
                      dataKey="movie"
                      name="Movies"
                      fill={MEDIA_KIND_COLORS.movie.chart}
                      animationMatchBy={matchByDate}
                    />
                    <Bar
                      dataKey="tv"
                      name="TV"
                      fill={MEDIA_KIND_COLORS.tv.chart}
                      animationMatchBy={matchByDate}
                    />
                    <Bar
                      dataKey="anime"
                      name="Anime"
                      fill={MEDIA_KIND_COLORS.anime.chart}
                      animationMatchBy={matchByDate}
                    />
                    <Bar
                      dataKey="game"
                      name="Games"
                      fill={MEDIA_KIND_COLORS.game.chart}
                      animationMatchBy={matchByDate}
                    />
                    <Bar
                      dataKey="book"
                      name="Books"
                      fill={MEDIA_KIND_COLORS.book.chart}
                      animationMatchBy={matchByDate}
                    />
                    <Bar
                      dataKey="music"
                      name="Music"
                      fill={MEDIA_KIND_COLORS.music.chart}
                      animationMatchBy={matchByDate}
                    />
                  </BarStack>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Bento Highlights Grid */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6">
        {/* Recent Diary */}
        <Card className="lg:col-span-7">
          <CardHeader>
            <div>
              <CardTitle>Recent Diary</CardTitle>
              <CardDescription>Latest logged consumption</CardDescription>
            </div>
            <PageLink to="/diary" variant="card-action">
              View Full Diary
            </PageLink>
          </CardHeader>
          <CardContent>
            {recentDiaryDays.length === 0 ? (
              <Empty
                text="No diary entries yet."
                action={
                  <Button size="sm" onClick={() => openQuickLog()}>
                    <HugeiconsIcon icon={Add01Icon} size={15} />
                    Log Your First Entry
                  </Button>
                }
              />
            ) : (
              <DiaryLedger days={recentDiaryDays} variant="compact" />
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
            <PageLink
              to="/library/$kind"
              params={{ kind: "games" }}
              variant="card-action"
            >
              Open Games
            </PageLink>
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
            <PageLink to="/music" variant="card-action">
              Open Music
            </PageLink>
          </CardHeader>
          <CardContent>
            {data.musicSnapshot.recentListens.length === 0 &&
            data.musicSnapshot.topArtists.length === 0 ? (
              <Empty
                text="No scrobbles yet. Connect a ListenBrainz scrobbler or import Spotify history in Settings."
                action={
                  <PageLink
                    to="/settings"
                    search={{ tab: "api" }}
                    variant="action"
                    icon={Settings02Icon}
                  >
                    Open Settings
                  </PageLink>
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

        {/* Quick Continue / Recently Active */}
        <Card className="lg:col-span-5">
          <CardHeader>
            <div>
              <CardTitle>Quick Continue</CardTitle>
              <CardDescription>Jump back into active titles</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {activeQuickItems.length === 0 ? (
              <Empty text="Ongoing shows, anime, books, and games will appear here for one-click logging." />
            ) : (
              <ul className="divide-y divide-border">
                {activeQuickItems.map(({ item, lastUnit, lastDate }) => (
                  <li
                    key={item.id}
                    className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <Link
                        to="/item/$id"
                        params={{ id: item.id }}
                        className="shrink-0"
                      >
                        <MediaPoster
                          src={item.posterUrl}
                          alt={item.title}
                          kind={item.kind}
                          size="xs"
                        />
                      </Link>
                      <div className="min-w-0 flex-1">
                        <Link
                          to="/item/$id"
                          params={{ id: item.id }}
                          className="block truncate text-sm font-medium text-foreground hover:underline"
                        >
                          {item.title}
                        </Link>
                        <p className="truncate text-xs text-muted-foreground tabular-nums">
                          {lastUnit} · {formatShortDate(lastDate)}
                        </p>
                      </div>
                    </div>
                    <Button
                      size="xs"
                      variant="outline"
                      className="shrink-0"
                      onClick={() => openQuickLog({ presetItem: item })}
                    >
                      <HugeiconsIcon icon={Add01Icon} size={13} />
                      Log
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
