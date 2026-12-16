const MS = 1000;
const LOCALE = "en-CA";

interface Wall {
  readonly y: number;
  readonly m: number;
  readonly d: number;
  readonly offsetMs: number;
}

/** Wall-clock date of an instant in `timeZone` and the UTC offset in force at that instant. */
const wallAt = (ms: number, timeZone: string): Wall => {
  const parts = new Intl.DateTimeFormat(LOCALE, {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
    second: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(ms));
  const get = (type: string): number => Number(parts.find((p) => p.type === type)?.value);
  const wallMs = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return { y: get("year"), m: get("month"), d: get("day"), offsetMs: wallMs - Math.floor(ms / MS) * MS };
};

/** "2026-12-16" for the calendar day of `now` (ms since epoch) in `timeZone`, e.g. "Europe/Vienna". */
export const dayKey = (now: number, timeZone: string): string =>
  new Date(now).toLocaleDateString(LOCALE, { timeZone });

/** Instant (ms) of 00:00 in `timeZone` on the calendar day that contains `now`. DST changeover days are exact. */
export const dayStart = (now: number, timeZone: string): number => {
  const wall = wallAt(now, timeZone);
  const midnightUtc = Date.UTC(wall.y, wall.m - 1, wall.d);
  const guess = midnightUtc - wall.offsetMs;
  return midnightUtc - wallAt(guess, timeZone).offsetMs;
};

/** Instant (ms) of 00:00 on the NEXT calendar day in `timeZone` (when a daily cap resets). */
export const nextDayStart = (now: number, timeZone: string): number => {
  const wall = wallAt(now, timeZone);
  const nextMidnightUtc = Date.UTC(wall.y, wall.m - 1, wall.d + 1);
  const guess = nextMidnightUtc - wall.offsetMs;
  return nextMidnightUtc - wallAt(guess, timeZone).offsetMs;
};

/** How many of the timestamps (ms) fall on the same calendar day as `now` in `timeZone`. */
export const countToday = (timestamps: readonly number[], now: number, timeZone: string): number => {
  const start = dayStart(now, timeZone);
  const end = nextDayStart(now, timeZone);
  return timestamps.filter((at) => at >= start && at < end).length;
};

/** Mails still allowed today: `limit - sentToday`, never below 0. */
export const remainingToday = (sentToday: number, limit: number): number => Math.max(0, limit - sentToday);
