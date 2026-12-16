/** Austrian public holidays for any year and business-day arithmetic. */
import { fail } from "../errors/index.ts";
import {
  addDaysIso, DEFAULT_TIME_ZONE, instantFromWallClock, isoFromUtcMs, wallClockOf, weekdayOf,
} from "./calendar.ts";

export interface Holiday {
  /** "YYYY-MM-DD" */
  readonly date: string;
  readonly name: string;
}

export interface BusinessDayOptions {
  /** ISO dates ("YYYY-MM-DD") that are not business days, besides Saturday and Sunday. Default none. */
  readonly holidays?: readonly string[];
  /** IANA time zone that decides which calendar day a Date falls on. Default "Europe/Vienna". */
  readonly timeZone?: string;
}

const FIXED_HOLIDAYS: readonly (readonly [string, string])[] = [
  ["01-01", "Neujahr"], ["01-06", "Heilige Drei Koenige"], ["05-01", "Staatsfeiertag"], ["08-15", "Mariae Himmelfahrt"],
  ["10-26", "Nationalfeiertag"], ["11-01", "Allerheiligen"], ["12-08", "Mariae Empfaengnis"], ["12-25", "Christtag"],
  ["12-26", "Stefanitag"],
];

/** Offsets in days from Easter Sunday. */
const EASTER_HOLIDAYS: readonly (readonly [number, string])[] = [
  [1, "Ostermontag"], [39, "Christi Himmelfahrt"], [50, "Pfingstmontag"], [60, "Fronleichnam"],
];

/** Easter Sunday as "YYYY-MM-DD" (anonymous Gregorian algorithm, valid for the Gregorian calendar). */
export const easterSunday = (year: number): string => {
  if (!Number.isInteger(year) || year < 1583 || year > 9999) {
    return fail({ code: "shipping_bad_year", message: `${String(year)} is outside the Gregorian range 1583-9999.`,
      fix: "Pass a four-digit year from 1583 on." });
  }
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const g = Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return isoFromUtcMs(Date.UTC(year, month - 1, day));
};

/** The nine fixed and four Easter-based Austrian public holidays of a year, sorted by date. */
export const austrianHolidays = (year: number): readonly Holiday[] => {
  const easter = easterSunday(year);
  const fixed = FIXED_HOLIDAYS.map(([day, name]) => ({ date: `${String(year).padStart(4, "0")}-${day}`, name }));
  const moving = EASTER_HOLIDAYS.map(([offset, name]) => ({ date: addDaysIso(easter, offset), name }));
  return [...fixed, ...moving].sort((a, b) => a.date.localeCompare(b.date));
};

/** Holiday dates of several years as one flat list, ready for `BusinessDayOptions.holidays`. */
export const austrianHolidayDates = (fromYear: number, toYear: number): readonly string[] => {
  const years = Array.from({ length: Math.max(0, toYear - fromYear + 1) }, (_, index) => fromYear + index);
  return years.flatMap((year) => austrianHolidays(year).map((holiday) => holiday.date));
};

/** True when the Date falls on a weekday that is not in `holidays` (in the given time zone). */
export const isBusinessDay = (date: Date, options: BusinessDayOptions = {}): boolean => {
  const { holidays = [], timeZone = DEFAULT_TIME_ZONE } = options;
  const { iso } = wallClockOf(date, timeZone);
  const weekday = weekdayOf(iso);
  return weekday !== 0 && weekday !== 6 && !holidays.includes(iso);
};

/**
 * Moves forward by `days` business days (Saturdays, Sundays and `holidays` do not count) and keeps the wall-clock time.
 * With 0 days the Date is returned unchanged, even on a weekend. Only whole non-negative days are accepted.
 */
export const addBusinessDays = (date: Date, days: number, options: BusinessDayOptions = {}): Date => {
  const { holidays = [], timeZone = DEFAULT_TIME_ZONE } = options;
  if (!Number.isInteger(days) || days < 0) {
    return fail({ code: "shipping_bad_days", message: `${String(days)} is not a whole number of days of 0 or more.`,
      fix: "Pass a non-negative integer.", details: { days } });
  }
  const clock = wallClockOf(date, timeZone);
  let iso = clock.iso;
  let remaining = days;
  while (remaining > 0) {
    iso = addDaysIso(iso, 1);
    const weekday = weekdayOf(iso);
    if (weekday !== 0 && weekday !== 6 && !holidays.includes(iso)) remaining -= 1;
  }
  return days === 0 ? new Date(date.getTime()) : instantFromWallClock({ ...clock, iso }, timeZone);
};
