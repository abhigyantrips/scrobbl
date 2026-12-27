import { createFileRoute } from "@tanstack/react-router";
import { MEDIA_KINDS, type MediaKind } from "../../shared/types";
import { DiaryPage } from "@/features/diary/diary-page";

export type DiarySearch = {
  kind?: MediaKind;
  tag?: string;
  q?: string;
  from?: string;
  to?: string;
};

const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

function isMediaKind(value: unknown): value is MediaKind {
  return typeof value === "string" && (MEDIA_KINDS as readonly string[]).includes(value);
}

function asNonEmptyString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function asYmd(value: unknown): string | undefined {
  return typeof value === "string" && YMD_RE.test(value) ? value : undefined;
}

export const Route = createFileRoute("/diary")({
  validateSearch: (search: Record<string, unknown>): DiarySearch => ({
    kind: isMediaKind(search.kind) ? search.kind : undefined,
    tag: asNonEmptyString(search.tag),
    q: asNonEmptyString(search.q),
    from: asYmd(search.from),
    to: asYmd(search.to),
  }),
  component: DiaryPage,
});
