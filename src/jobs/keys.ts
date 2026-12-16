const SEPARATOR = "|";

/** A stable key from parts: the same parts always give the same key, different parts never collide. */
export const idempotencyKey = (...parts: readonly (string | number)[]): string =>
  parts.map((part) => String(part).replaceAll("\\", "\\\\").replaceAll(SEPARATOR, `\\${SEPARATOR}`)).join(SEPARATOR);

/** The UTC calendar day of a unix time as YYYY-MM-DD. */
export const utcDayKey = (unixSeconds: number): string => new Date(unixSeconds * 1000).toISOString().slice(0, 10);

/** A key that repeats once per UTC day: "send this alert at most once per day". */
export const dailyKey = (unixSeconds: number, ...parts: readonly (string | number)[]): string =>
  idempotencyKey(utcDayKey(unixSeconds), ...parts);

/** True when `key` was already used. Pass the keys seen so far. */
export const alreadyDone = (seen: ReadonlySet<string>, key: string): boolean => seen.has(key);
