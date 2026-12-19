import { createHash } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { ConsumptionLogWithItem } from "../../shared/types.js";
import {
  diaryQuerySchema,
  musicQuerySchema,
  overviewQuerySchema,
} from "../../shared/validation.js";
import type { AuthGuards } from "../auth.js";
import type { ScrobblDatabase } from "../database.js";

export type ReadApiRoutesOptions = {
  db: ScrobblDatabase;
  guards: AuthGuards;
  defaultTimezone: string;
  publicOrigin?: string;
};

function computeWeakEtag(payload: string): string {
  const hash = createHash("sha256")
    .update(payload, "utf8")
    .digest("hex")
    .slice(0, 16);
  return `W/"${hash}"`;
}

function sendWithEtag(
  request: FastifyRequest,
  reply: FastifyReply,
  serialized: string,
  contentType: string,
): FastifyReply {
  const etag = computeWeakEtag(serialized);
  reply
    .header("ETag", etag)
    .header("Cache-Control", "private, max-age=0, must-revalidate")
    .header("Vary", "Authorization, Cookie");

  const ifNoneMatch = request.headers["if-none-match"];
  if (typeof ifNoneMatch === "string") {
    const candidates = ifNoneMatch.split(",").map((part) => part.trim());
    if (candidates.includes(etag) || candidates.includes("*")) {
      return reply.code(304).send();
    }
  }

  return reply.type(contentType).send(serialized);
}

function formatDuration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hours > 0 && mins > 0) return `${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h`;
  return `${mins}m`;
}

function formatLogBadge(log: ConsumptionLogWithItem): string {
  switch (log.kind) {
    case "movie": {
      const parts: string[] = [];
      if (log.progressPercent != null) parts.push(`${log.progressPercent}%`);
      if (log.durationMinutes != null)
        parts.push(formatDuration(log.durationMinutes));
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

function resolveOrigin(request: FastifyRequest, publicOrigin?: string): string {
  if (publicOrigin) return publicOrigin.replace(/\/+$/, "");
  return `${request.protocol}://${request.host}`;
}

export function registerReadApiRoutes(
  app: FastifyInstance,
  options: ReadApiRoutesOptions,
): void {
  const { db, guards, defaultTimezone, publicOrigin } = options;

  app.get(
    "/api/v1/now-playing",
    { preHandler: guards.requireRead },
    async (request, reply) => {
      const payload = db.getNowPlaying();
      return sendWithEtag(
        request,
        reply,
        JSON.stringify(payload),
        "application/json; charset=utf-8",
      );
    },
  );

  app.get(
    "/api/v1/overview",
    { preHandler: guards.requireRead },
    async (request, reply) => {
      const { range } = overviewQuerySchema.parse(request.query);
      const payload = db.getOverview(range, defaultTimezone);
      return sendWithEtag(
        request,
        reply,
        JSON.stringify(payload),
        "application/json; charset=utf-8",
      );
    },
  );

  app.get(
    "/api/v1/diary",
    { preHandler: guards.requireRead },
    async (request, reply) => {
      const query = diaryQuerySchema.parse(request.query);
      const payload = db.getDiary({
        kind: query.kind,
        tag: query.tag,
        q: query.q,
        from: query.from,
        to: query.to,
        cursor: query.cursor,
        limit: query.limit,
      });
      return sendWithEtag(
        request,
        reply,
        JSON.stringify(payload),
        "application/json; charset=utf-8",
      );
    },
  );

  app.get(
    "/api/v1/music",
    { preHandler: guards.requireRead },
    async (request, reply) => {
      const query = musicQuerySchema.parse(request.query);
      const payload = db.getMusicAnalytics(query.range, defaultTimezone, {
        cursor: query.cursor,
        limit: query.limit,
      });
      return sendWithEtag(
        request,
        reply,
        JSON.stringify(payload),
        "application/json; charset=utf-8",
      );
    },
  );

  app.get<{ Params: { id: string } }>(
    "/api/v1/items/:id",
    { preHandler: guards.requireRead },
    async (request, reply) => {
      const payload = db.getItemDetail(request.params.id);
      if (!payload) {
        return reply.code(404).send({ error: "Item not found" });
      }
      return sendWithEtag(
        request,
        reply,
        JSON.stringify(payload),
        "application/json; charset=utf-8",
      );
    },
  );

  app.get(
    "/api/v1/feed.json",
    { preHandler: guards.requireRead },
    async (request, reply) => {
      const origin = resolveOrigin(request, publicOrigin);
      const profile = db.getProfileSettings(defaultTimezone);
      const logs = db.getRecentLogsForFeed(50);

      const feed = {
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
            title: `${log.item.title} (${badge})`,
            summary,
            content_text: contentText,
            ...(log.item.posterUrl ? { image: log.item.posterUrl } : {}),
            date_published: new Date(log.loggedAt).toISOString(),
            tags: [log.kind, ...log.tags],
          };
        }),
      };

      return sendWithEtag(
        request,
        reply,
        JSON.stringify(feed),
        "application/feed+json; charset=utf-8",
      );
    },
  );

  app.get(
    "/api/v1/feed.xml",
    { preHandler: guards.requireRead },
    async (request, reply) => {
      const origin = resolveOrigin(request, publicOrigin);
      const profile = db.getProfileSettings(defaultTimezone);
      const logs = db.getRecentLogsForFeed(50);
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

      const xml = [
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

      return sendWithEtag(
        request,
        reply,
        xml,
        "application/atom+xml; charset=utf-8",
      );
    },
  );
}
