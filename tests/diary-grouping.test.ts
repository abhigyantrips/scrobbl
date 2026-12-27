import { test } from "node:test";
import assert from "node:assert/strict";
import type {
  ConsumptionLogWithItem,
  MediaItem,
  MediaKind,
} from "../src/shared/types.js";
import {
  formatDiarySubEntry,
  formatEntryEpisodeLabel,
  groupDayEntriesByItem,
  summarizeDiaryItemGroup,
} from "../src/web/lib/diary-grouping.js";

function makeItem(id: string, kind: MediaKind, title: string): MediaItem {
  return {
    id,
    kind,
    provider: "manual",
    externalId: id,
    title,
    subtitle: null,
    year: null,
    posterUrl: null,
    localPoster: null,
    runtimeMinutes: null,
    pageCount: null,
    episodeCount: null,
    baselineEpisodes: null,
    baselineSeason: null,
    baselineEpisode: null,
    externalUrl: null,
    metadata: null,
    overrides: null,
    ignored: false,
    createdAt: 1,
    updatedAt: 1,
  };
}

function makeLog(
  overrides: Partial<ConsumptionLogWithItem> & {
    id: string;
    item: MediaItem;
  },
): ConsumptionLogWithItem {
  return {
    id: overrides.id,
    itemId: overrides.item.id,
    kind: overrides.item.kind,
    loggedAt: overrides.loggedAt ?? 1_700_000_000_000,
    loggedDate: overrides.loggedDate ?? "2026-12-25",
    durationMinutes: overrides.durationMinutes ?? null,
    progressPercent: overrides.progressPercent ?? null,
    season: overrides.season ?? null,
    epStart: overrides.epStart ?? null,
    epEnd: overrides.epEnd ?? null,
    pageStart: overrides.pageStart ?? null,
    pageEnd: overrides.pageEnd ?? null,
    pagesRead: overrides.pagesRead ?? null,
    rating: overrides.rating ?? null,
    note: overrides.note ?? null,
    tags: overrides.tags ?? [],
    source: overrides.source ?? "manual",
    createdAt: overrides.createdAt ?? 1,
    updatedAt: overrides.updatedAt ?? 1,
    item: overrides.item,
  };
}

test("groupDayEntriesByItem consolidates same-day entries including interleaved items", () => {
  const mc = makeItem("mc", "game", "Minecraft");
  const op = makeItem("op", "anime", "ONE PIECE");

  const logs = [
    makeLog({ id: "l1", item: mc, durationMinutes: 180, loggedAt: 3000 }),
    makeLog({ id: "l2", item: op, epStart: 1026, epEnd: 1026, durationMinutes: 24, loggedAt: 2500 }),
    makeLog({ id: "l3", item: mc, durationMinutes: 120, loggedAt: 2000 }),
    makeLog({ id: "l4", item: mc, durationMinutes: 90, loggedAt: 1000 }),
  ];

  const groups = groupDayEntriesByItem(logs);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].itemId, "mc");
  assert.deepEqual(
    groups[0].entries.map((e) => e.id),
    ["l1", "l3", "l4"],
  );
  assert.equal(groups[1].itemId, "op");
  assert.deepEqual(
    groups[1].entries.map((e) => e.id),
    ["l2"],
  );
});

test("summarizeDiaryItemGroup aggregates multi-session games into total duration", () => {
  const mc = makeItem("mc", "game", "Minecraft");
  const [group] = groupDayEntriesByItem([
    makeLog({ id: "g1", item: mc, durationMinutes: 180 }),
    makeLog({ id: "g2", item: mc, durationMinutes: 120 }),
    makeLog({ id: "g3", item: mc, durationMinutes: 90 }),
  ]);

  assert.deepEqual(summarizeDiaryItemGroup(group), {
    titleBadge: "3 Sessions",
    cumulation: "6 Hrs 30 Mins",
  });

  assert.deepEqual(formatDiarySubEntry(group.entries[0]), {
    primary: "3 Hrs",
    secondary: null,
  });
  assert.deepEqual(formatDiarySubEntry(group.entries[2]), {
    primary: "1 Hr 30 Mins",
    secondary: null,
  });
});

test("summarizeDiaryItemGroup shows total episodes next to title and total duration on right for anime", () => {
  const op = makeItem("op", "anime", "ONE PIECE");
  const [group] = groupDayEntriesByItem([
    makeLog({ id: "a1", item: op, epStart: 1028, epEnd: 1030, durationMinutes: 72 }),
    makeLog({ id: "a2", item: op, epStart: 1028, epEnd: 1028, durationMinutes: 24 }),
    makeLog({ id: "a3", item: op, epStart: 1027, epEnd: 1027, durationMinutes: 24 }),
  ]);

  assert.deepEqual(summarizeDiaryItemGroup(group), {
    titleBadge: "5 Episodes",
    cumulation: "2 Hrs",
  });

  assert.deepEqual(formatDiarySubEntry(group.entries[0]), {
    primary: "Ep 1028–1030",
    secondary: "1 Hr 12 Mins",
  });
  assert.deepEqual(formatDiarySubEntry(group.entries[2]), {
    primary: "Ep 1027",
    secondary: "24 Mins",
  });
});

test("single-entry anime and TV place episode badge next to title and duration on right", () => {
  const frieren = makeItem("fr", "anime", "Frieren");
  const [singleAnime] = groupDayEntriesByItem([
    makeLog({ id: "f1", item: frieren, epStart: 14, epEnd: 14, durationMinutes: 24 }),
  ]);
  assert.deepEqual(summarizeDiaryItemGroup(singleAnime), {
    titleBadge: "Ep 14",
    cumulation: "24 Mins",
  });

  const [noDurationAnime] = groupDayEntriesByItem([
    makeLog({ id: "f2", item: frieren, epStart: 15, epEnd: 17, durationMinutes: null }),
  ]);
  assert.deepEqual(summarizeDiaryItemGroup(noDurationAnime), {
    titleBadge: "3 Episodes",
    cumulation: "Ep 15–17",
  });

  const sev = makeItem("sv", "tv", "Severance");
  const [tvGroup] = groupDayEntriesByItem([
    makeLog({ id: "t1", item: sev, season: 2, epStart: 4, epEnd: 4, durationMinutes: 45 }),
    makeLog({ id: "t2", item: sev, season: 2, epStart: 3, epEnd: 3, durationMinutes: 45 }),
  ]);
  assert.deepEqual(summarizeDiaryItemGroup(tvGroup), {
    titleBadge: "2 Episodes",
    cumulation: "1 Hr 30 Mins",
  });
  assert.equal(formatEntryEpisodeLabel(tvGroup.entries[0]), "S02 E04");
});

test("book and movie groups summarize cumulation cleanly", () => {
  const models = makeItem("bk1", "book", "Models");
  const [singlePctBook] = groupDayEntriesByItem([
    makeLog({ id: "b1", item: models, progressPercent: 38 }),
  ]);
  assert.deepEqual(summarizeDiaryItemGroup(singlePctBook), {
    titleBadge: null,
    cumulation: "38%",
  });

  const hailMary = makeItem("bk2", "book", "Project Hail Mary");
  const [multiBook] = groupDayEntriesByItem([
    makeLog({ id: "b2", item: hailMary, pageStart: 166, pageEnd: 210, pagesRead: 45, progressPercent: 42 }),
    makeLog({ id: "b3", item: hailMary, pageStart: 120, pageEnd: 165, pagesRead: 46, progressPercent: 33 }),
  ]);
  assert.deepEqual(summarizeDiaryItemGroup(multiBook), {
    titleBadge: "2 Sessions",
    cumulation: "91p · 42%",
  });
  assert.deepEqual(formatDiarySubEntry(multiBook.entries[0]), {
    primary: "p. 166–210",
    secondary: "45p · 42%",
  });

  const dune = makeItem("mv1", "movie", "Dune: Part Two");
  const [completedMovie] = groupDayEntriesByItem([
    makeLog({ id: "m1", item: dune, durationMinutes: 166, progressPercent: 100 }),
  ]);
  assert.deepEqual(summarizeDiaryItemGroup(completedMovie), {
    titleBadge: null,
    cumulation: "2 Hrs 46 Mins",
  });

  const [partialMovie] = groupDayEntriesByItem([
    makeLog({ id: "m2", item: dune, durationMinutes: 75, progressPercent: 45 }),
  ]);
  assert.deepEqual(summarizeDiaryItemGroup(partialMovie), {
    titleBadge: "45%",
    cumulation: "1 Hr 15 Mins",
  });
});

test("groupDayEntriesByItem orders same-day anime, TV, and book entries by progression even if timestamps are out of order", () => {
  const op = makeItem("op", "anime", "ONE PIECE");
  const [animeGroup] = groupDayEntriesByItem([
    makeLog({ id: "ep1034", item: op, epStart: 1034, epEnd: 1037, loggedAt: 14_04 }),
    makeLog({ id: "ep1038", item: op, epStart: 1038, epEnd: 1039, loggedAt: 12_00 }),
    makeLog({ id: "ep1033", item: op, epStart: 1033, epEnd: 1033, loggedAt: 4_37 }),
  ]);
  assert.deepEqual(
    animeGroup.entries.map((e) => e.id),
    ["ep1038", "ep1034", "ep1033"],
  );

  const bk = makeItem("bk", "book", "Dune");
  const [bookGroup] = groupDayEntriesByItem([
    makeLog({ id: "p1", item: bk, pageStart: 100, pageEnd: 140, loggedAt: 14_04 }),
    makeLog({ id: "p2", item: bk, pageStart: 141, pageEnd: 185, loggedAt: 12_00 }),
  ]);
  assert.deepEqual(
    bookGroup.entries.map((e) => e.id),
    ["p2", "p1"],
  );
});
