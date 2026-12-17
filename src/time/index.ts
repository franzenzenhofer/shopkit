/**
 * Time checks shared by the whole kit. A missing or broken clock must stop the call: every comparison with NaN is
 * false, so without this check an expired thing would count as valid.
 */
import { fail } from "../errors/index.ts";

export const DAY_SECONDS = 86_400;
export const DAY_MS = DAY_SECONDS * 1000;
/** Unix seconds above this (year 5138) are milliseconds passed by mistake. */
export const MAX_UNIX_SECONDS = 100_000_000_000;

/** Returns a finite timestamp in milliseconds, throws otherwise. `code` is the error code of the calling module. */
export const assertMillis = (value: number, label = "now", code = "time_invalid"): number =>
  Number.isFinite(value) ? value
    : fail({ code, message: `${label} ${String(value)} is not a finite timestamp.`,
      fix: `Pass ${label} as milliseconds since the epoch, for example Date.now().`, details: { label } });

/** Returns a timestamp in unix SECONDS, throws when it is not finite or looks like milliseconds. */
export const assertUnixSeconds = (value: number, label = "now", code = "time_invalid"): number =>
  Number.isFinite(value) && value < MAX_UNIX_SECONDS ? value
    : fail({ code, message: `${label} ${String(value)} is not a time in unix seconds.`,
      fix: `Pass ${label} in seconds, for example Math.floor(Date.now() / 1000). Date.now() alone is milliseconds.`,
      details: { label } });
