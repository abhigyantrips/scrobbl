import type {
  ConsumptionLogWithItem,
  ProfileSettings,
} from "../../shared/types.js";
import { LOCAL_POSTER_URL_PREFIX } from "../posters.js";

function formatDuration(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  const hrLabel = hours === 1 ? "Hr" : "Hrs";
  const minLabel = mins === 1 ? "Min" : "Mins";
  if (hours > 0 && mins > 0) return `${hours} ${hrLabel} ${mins} ${minLabel}`;
  if (hours > 0) return `${hours} ${hrLabel}`;
  return `${mins} ${minLabel}`;
}

export function formatLogBadge(log: ConsumptionLogWithItem): string {
  switch (log.kind) {
    case "movie": {
      const parts: string[] = [];
      if (log.progressPercent != null) parts.push(`${log.progressPercent}%`);
      if (log.durationMinutes != null) {
        parts.push(formatDuration(log.durationMinutes));
      }
      return parts.join(" · ") || "Watched";
    }
    case "tv": {
      const s = `S${String(log.season ?? 1).padStart(2, "0")}`;
      const start = log.epStart ?? 1;
      const end = log.epEnd ?? start;
      const ep =
        end > start
          ? `E${String(start).padStart(2, "0")}–E${String(end).padStart(2, "0")}`
          : `E${String(start).padStart(2, "0")}`;
      return `${s} ${ep}`;
    }
    case "anime": {
      const start = log.epStart ?? 1;
      const end = log.epEnd ?? start;
      return end > start ? `Ep ${start}–${end}` : `Ep ${start}`;
    }
    case "game":
      return log.durationMinutes != null
        ? formatDuration(log.durationMinutes)
        : "Played";
    case "book": {
      if (log.pageStart != null && log.pageEnd != null) {
        const count = log.pagesRead ?? log.pageEnd - log.pageStart + 1;
        return `p. ${log.pageStart}–${log.pageEnd} (${count}p)`;
      }
      if (log.pagesRead != null) return `${log.pagesRead} pages`;
      if (log.progressPercent != null) return `${log.progressPercent}%`;
      return "Read";
    }
  }
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function resolvePosterUrlForExternal(
  posterUrl: string | null,
  origin: string,
): string | null {
  if (!posterUrl) return null;
  if (posterUrl.startsWith(LOCAL_POSTER_URL_PREFIX)) {
    return `${origin}${posterUrl}`;
  }
  return posterUrl;
}

export function buildJsonFeed(options: {
  origin: string;
  profile: ProfileSettings;
  logs: ConsumptionLogWithItem[];
}): Record<string, unknown> {
  const { origin, profile, logs } = options;

  return {
    version: "https://jsonfeed.org/version/1.1",
    title: `${profile.displayName} — Consumption Diary`,
    home_page_url: origin,
    feed_url: `${origin}/api/v1/feed.json`,
    description: profile.bio || "Personal media consumption log",
    authors: [{ name: profile.displayName }],
    items: logs.map((log) => {
      const badge = formatLogBadge(log);
      const ratingPart = log.rating != null ? ` · ★ ${log.rating}/10` : "";
      const summary = `${badge}${ratingPart}`;
      const contentText = log.note ? `${summary}\n\n${log.note}` : summary;
      return {
        id: log.id,
        url: `${origin}/item/${encodeURIComponent(log.itemId)}`,
        ...(log.item.externalUrl ? { external_url: log.item.externalUrl } : {}),
        title: `${log.item.title} (${badge})`,
        summary,
        content_text: contentText,
        ...(log.item.posterUrl
          ? {
              image: resolvePosterUrlForExternal(log.item.posterUrl, origin),
            }
          : {}),
        date_published: new Date(log.loggedAt).toISOString(),
        tags: [log.kind, ...log.tags],
      };
    }),
  };
}

export function buildAtomFeed(options: {
  origin: string;
  profile: ProfileSettings;
  logs: ConsumptionLogWithItem[];
}): string {
  const { origin, profile, logs } = options;
  const updatedIso =
    logs.length > 0
      ? new Date(logs[0].loggedAt).toISOString()
      : new Date(0).toISOString();

  const entriesXml = logs
    .map((log) => {
      const badge = formatLogBadge(log);
      const ratingPart = log.rating != null ? ` · ★ ${log.rating}/10` : "";
      const summary = `${badge}${ratingPart}`;
      const body = log.note ? `${summary}\n\n${log.note}` : summary;
      const itemUrl = `${origin}/item/${encodeURIComponent(log.itemId)}`;
      const publishedIso = new Date(log.loggedAt).toISOString();
      const categories = [log.kind, ...log.tags]
        .map((tag) => `    <category term="${escapeXml(tag)}"/>`)
        .join("\n");

      return [
        "  <entry>",
        `    <id>urn:scrobbl:log:${escapeXml(log.id)}</id>`,
        `    <title>${escapeXml(`${log.item.title} (${badge})`)}</title>`,
        `    <link href="${escapeXml(itemUrl)}" rel="alternate"/>`,
        ...(log.item.externalUrl
          ? [
              `    <link href="${escapeXml(log.item.externalUrl)}" rel="related"/>`,
            ]
          : []),
        `    <updated>${publishedIso}</updated>`,
        `    <published>${publishedIso}</published>`,
        `    <summary type="text">${escapeXml(body)}</summary>`,
        categories,
        "  </entry>",
      ]
        .filter(Boolean)
        .join("\n");
    })
    .join("\n");

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<feed xmlns="http://www.w3.org/2005/Atom">',
    `  <id>${escapeXml(`${origin}/api/v1/feed.xml`)}</id>`,
    `  <title>${escapeXml(`${profile.displayName} — Consumption Diary`)}</title>`,
    `  <link href="${escapeXml(`${origin}/api/v1/feed.xml`)}" rel="self" type="application/atom+xml"/>`,
    `  <link href="${escapeXml(origin)}" rel="alternate" type="text/html"/>`,
    `  <updated>${updatedIso}</updated>`,
    `  <author><name>${escapeXml(profile.displayName)}</name></author>`,
    entriesXml,
    "</feed>",
  ]
    .filter(Boolean)
    .join("\n");
}
