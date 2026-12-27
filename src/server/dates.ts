import type { TimeRange } from "../shared/types.js";

const DAY_MS = 86_400_000;

export function isValidTimezone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone }).format(0);
    return true;
  } catch {
    return false;
  }
}

export function resolveTimezone(timeZone?: string | null): string {
  const candidate = timeZone?.trim();
  if (candidate && isValidTimezone(candidate)) {
    return candidate;
  }
  return "Asia/Kolkata";
}

export function formatDateInTimezone(
  timestampMs: number,
  timeZone: string,
): string {
  const tz = resolveTimezone(timeZone);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(timestampMs));
}

function getTimezoneOffsetMs(timestampMs: number, timeZone: string): number {
  const tz = resolveTimezone(timeZone);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(timestampMs));

  const get = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value ?? 0);
  const tzAsUtc = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour"),
    get("minute"),
    get("second"),
  );
  return tzAsUtc - timestampMs;
}

export function dateStringToTimestampMs(
  dateStr: string,
  timeZone: string,
): number {
  const [y, m, d] = dateStr.split("-").map(Number);
  const utcNoon = Date.UTC(y, m - 1, d, 12, 0, 0);
  return utcNoon - getTimezoneOffsetMs(utcNoon, timeZone);
}

/**
 * Returns the final millisecond (`23:59:59.999`) of `dateStr` in `timeZone`.
 * Used for date-only backdated logs so they sort after timed entries from that
 * day rather than at 12:00 noon in the middle of the day.
 */
export function dateStringToEndOfDayMs(
  dateStr: string,
  timeZone: string,
): number {
  const nextDate = addDaysToDateString(dateStr, 1);
  const [y, m, d] = nextDate.split("-").map(Number);
  const targetUtc = Date.UTC(y, m - 1, d, 0, 0, 0);
  const guess = targetUtc - getTimezoneOffsetMs(targetUtc, timeZone);
  const refinedMidnight = targetUtc - getTimezoneOffsetMs(guess, timeZone);
  return refinedMidnight - 1;
}

export function resolveLogTimestamps(
  input: { loggedAt?: number; loggedDate?: string },
  timezone: string,
  fallback?: { loggedAt: number; loggedDate: string },
  now = Date.now(),
): { loggedAt: number; loggedDate: string } {
  if (input.loggedAt !== undefined && input.loggedDate !== undefined) {
    return { loggedAt: input.loggedAt, loggedDate: input.loggedDate };
  }
  if (input.loggedAt !== undefined) {
    return {
      loggedAt: input.loggedAt,
      loggedDate: formatDateInTimezone(input.loggedAt, timezone),
    };
  }
  if (input.loggedDate !== undefined) {
    if (fallback && input.loggedDate === fallback.loggedDate) {
      return fallback;
    }
    const today = formatDateInTimezone(now, timezone);
    return {
      loggedAt:
        input.loggedDate === today
          ? now
          : dateStringToEndOfDayMs(input.loggedDate, timezone),
      loggedDate: input.loggedDate,
    };
  }
  if (fallback) {
    return fallback;
  }
  return {
    loggedAt: now,
    loggedDate: formatDateInTimezone(now, timezone),
  };
}

export function addDaysToDateString(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d) + deltaDays * DAY_MS);
  const year = dt.getUTCFullYear();
  const month = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const day = String(dt.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function getRangeStartDate(
  range: TimeRange,
  timeZone: string,
  now = Date.now(),
): string | null {
  if (range === "all") return null;
  const today = formatDateInTimezone(now, timeZone);
  switch (range) {
    case "7d":
      return addDaysToDateString(today, -6);
    case "30d":
      return addDaysToDateString(today, -29);
    case "90d":
      return addDaysToDateString(today, -89);
    case "1y":
      return addDaysToDateString(today, -364);
  }
}

export function listDateStringsBetween(
  startDate: string,
  endDate: string,
): string[] {
  const result: string[] = [];
  let cursor = startDate;
  while (cursor <= endDate) {
    result.push(cursor);
    cursor = addDaysToDateString(cursor, 1);
  }
  return result;
}
