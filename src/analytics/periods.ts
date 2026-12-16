/** Calendar helpers on "YYYY-MM-DD" day keys in one IANA time zone. Pure, no store, no globals. */

export type Period = "day" | "week" | "month";

/** One value on one day. */
export interface DayValue {
  readonly day: string;
  readonly value: number;
}

const SECONDS_PER_DAY = 86_400;
const MS = 1000;

const dayFormats = new Map<string, Intl.DateTimeFormat>();

const formatterFor = (timeZone: string): Intl.DateTimeFormat => {
  const cached = dayFormats.get(timeZone);
  if (cached !== undefined) return cached;
  const made = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
  dayFormats.set(timeZone, made);
  return made;
};

const parts = (unixSeconds: number, timeZone: string): Record<string, number> =>
  Object.fromEntries(formatterFor(timeZone).formatToParts(new Date(unixSeconds * MS)).map((p) => [p.type, Number(p.value)]));

const pad = (n: number): string => String(n).padStart(2, "0");

/** The calendar day of a unix timestamp in the given zone, e.g. "2026-12-16". */
export const dayKey = (unixSeconds: number, timeZone: string): string => {
  const p = parts(unixSeconds, timeZone);
  return `${p["year"]}-${pad(p["month"] ?? 1)}-${pad(p["day"] ?? 1)}`;
};

const toUtcDays = (key: string): number => {
  const [y, m, d] = key.split("-").map(Number);
  return Math.round(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1) / (MS * SECONDS_PER_DAY));
};

const fromUtcDays = (days: number): string => new Date(days * SECONDS_PER_DAY * MS).toISOString().slice(0, 10);

/** The day key `n` days after `key` (negative n goes back). */
export const addDays = (key: string, n: number): string => fromUtcDays(toUtcDays(key) + n);

/** Every day key from `from` to `to`, both included. */
export const dayRange = (from: string, to: string): readonly string[] =>
  Array.from({ length: Math.max(0, toUtcDays(to) - toUtcDays(from) + 1) }, (_, i) => addDays(from, i));

/** Monday of the ISO week that contains the day. */
export const weekStart = (key: string): string => {
  const weekday = (toUtcDays(key) + 3) % 7;
  return addDays(key, -weekday);
};

/** The bucket a day belongs to: the day itself, the Monday of its week, or "YYYY-MM". */
export const periodKey = (key: string, period: Period): string =>
  period === "day" ? key : period === "week" ? weekStart(key) : key.slice(0, 7);

/** Unix seconds of 00:00 on a day in the zone (handles daylight saving). */
export const dayStartUnix = (key: string, timeZone: string): number => {
  const naive = toUtcDays(key) * SECONDS_PER_DAY;
  const offsetAt = (instant: number): number => {
    const p = parts(instant, timeZone);
    return Date.UTC(p["year"] ?? 1970, (p["month"] ?? 1) - 1, p["day"] ?? 1, p["hour"], p["minute"], p["second"]) / MS - instant;
  };
  return naive - offsetAt(naive - offsetAt(naive));
};

/** First day (inclusive) and day after the last (exclusive) of the bucket named by a period key. */
export const periodBounds = (bucket: string, period: Period): { readonly first: string; readonly after: string } => {
  if (period === "day") return { first: bucket, after: addDays(bucket, 1) };
  if (period === "week") return { first: bucket, after: addDays(bucket, 7) };
  const [y, m] = bucket.split("-").map(Number);
  const next = (m ?? 1) === 12 ? `${(y ?? 1970) + 1}-01` : `${y}-${pad((m ?? 1) + 1)}`;
  return { first: `${bucket}-01`, after: `${next}-01` };
};

/** Fills gaps: one entry for every day from `from` to `to`, 0 where the input has no value; duplicates are summed. */
export const fillDays = (rows: readonly DayValue[], from: string, to: string): readonly DayValue[] => {
  const sums = new Map<string, number>();
  rows.forEach((row) => sums.set(row.day, (sums.get(row.day) ?? 0) + row.value));
  return dayRange(from, to).map((day) => ({ day, value: sums.get(day) ?? 0 }));
};

/** Sums day values into day, week (Monday start) or month buckets, sorted by bucket. */
export const aggregate = (rows: readonly DayValue[], period: Period): readonly { readonly bucket: string; readonly value: number; readonly days: number }[] => {
  const buckets = new Map<string, { value: number; days: number }>();
  rows.forEach((row) => {
    const key = periodKey(row.day, period);
    const entry = buckets.get(key) ?? { value: 0, days: 0 };
    buckets.set(key, { value: entry.value + row.value, days: entry.days + 1 });
  });
  return [...buckets.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([bucket, v]) => ({ bucket, ...v }));
};

/** One thing that happened at a unix timestamp (seconds), e.g. an order with its value. */
export interface TimedValue {
  readonly at: number;
  readonly value: number;
}

/** Buckets timestamps into day/week/month in the given IANA time zone and sums the values (gaps are not filled). */
export const bucketTimed = (rows: readonly TimedValue[], period: Period, timeZone = "UTC") =>
  aggregate(rows.map((row) => ({ day: dayKey(row.at, timeZone), value: row.value })), period);
