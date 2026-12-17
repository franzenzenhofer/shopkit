/** Time-zone aware calendar helpers on plain ISO dates ("2026-12-24"), built on Intl only. */
import { fail } from "../errors/index.ts";
import { DAY_MS } from "../time/index.ts";

export const DEFAULT_TIME_ZONE = "Europe/Vienna";
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export interface WallClock {
  readonly iso: string;
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
}

const pad = (value: number, size = 2): string => String(value).padStart(size, "0");

/** ISO date text from a UTC calendar date. */
export const isoFromUtcMs = (ms: number): string => {
  const date = new Date(ms);
  return `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
};

/** Parses "YYYY-MM-DD" to the UTC milliseconds of that day's midnight. Throws `shipping_bad_date`. */
export const utcMsFromIso = (iso: string): number => {
  const match = ISO_DATE.exec(iso);
  const ms = match === null ? Number.NaN : Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (Number.isNaN(ms) || isoFromUtcMs(ms) !== iso) {
    return fail({ code: "shipping_bad_date", message: `"${iso}" is not a calendar date.`,
      fix: 'Use the form "YYYY-MM-DD", for example "2026-12-24".', details: { iso } });
  }
  return ms;
};

/** Adds whole calendar days to an ISO date. */
export const addDaysIso = (iso: string, days: number): string => isoFromUtcMs(utcMsFromIso(iso) + days * DAY_MS);

/** 0 = Sunday ... 6 = Saturday for an ISO date. */
export const weekdayOf = (iso: string): number => new Date(utcMsFromIso(iso)).getUTCDay();

const formatterFor = (timeZone: string): Intl.DateTimeFormat => {
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit",
      day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  } catch {
    return fail({ code: "shipping_bad_time_zone", message: `"${timeZone}" is not a known time zone.`,
      fix: 'Pass an IANA time zone such as "Europe/Vienna".', details: { timeZone } });
  }
};

/** The calendar date and clock time a Date shows on a wall in `timeZone`. */
export const wallClockOf = (date: Date, timeZone: string): WallClock => {
  if (Number.isNaN(date.getTime())) {
    return fail({ code: "shipping_bad_date", message: "The date is invalid.", fix: "Pass a valid Date." });
  }
  const parts = Object.fromEntries(formatterFor(timeZone).formatToParts(date).map((part) => [part.type, part.value]));
  const hour = Number(parts.hour);
  return { iso: `${parts.year}-${parts.month}-${parts.day}`, hour, minute: Number(parts.minute), second: Number(parts.second) };
};

/** The instant at which `timeZone` shows the given date and clock time (DST gaps resolve forward). */
export const instantFromWallClock = (clock: WallClock, timeZone: string): Date => {
  const wallMs = utcMsFromIso(clock.iso) + ((clock.hour * 60 + clock.minute) * 60 + clock.second) * 1000;
  const offsetAt = (ms: number): number => {
    const shown = wallClockOf(new Date(ms), timeZone);
    return utcMsFromIso(shown.iso) + ((shown.hour * 60 + shown.minute) * 60 + shown.second) * 1000 - Math.floor(ms / 1000) * 1000;
  };
  const guess = wallMs - offsetAt(wallMs);
  return new Date(wallMs - offsetAt(guess));
};
