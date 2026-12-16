import { nextDayStart } from "./day.ts";

const MS = 1000;
const DEFAULT_TIME_ZONE = "Europe/Vienna";

/** Seconds to wait after the 1st, 2nd, ... failed attempt: 1 min, 5 min, 30 min, 2 h, 6 h. Then give up. */
export const DEFAULT_BACKOFF_SEC: readonly number[] = [60, 300, 1800, 7200, 21_600];

/**
 * Cloudflare Email Service refuses with E_DAILY_LIMIT_EXCEEDED ("account daily sending quota exceeded") when the
 * account-wide quota for non-verified recipients is used up:
 * https://developers.cloudflare.com/email-service/platform/limits/#daily-sending-limits
 */
export const isQuotaError = (text: string): boolean => /E_DAILY_LIMIT_EXCEEDED|daily sending quota/i.test(text);

/** Seconds to wait after `failedAttempts` failures (1-based), or undefined when the schedule is used up. */
export const backoffDelaySec = (failedAttempts: number, schedule: readonly number[] = DEFAULT_BACKOFF_SEC): number | undefined =>
  failedAttempts < 1 ? 0 : schedule[failedAttempts - 1];

/** Instant (ms) of the next attempt after `failedAttempts` failures at `now` (ms), or undefined when used up. */
export const nextAttemptAt = (
  now: number,
  failedAttempts: number,
  schedule: readonly number[] = DEFAULT_BACKOFF_SEC,
): number | undefined => {
  const delay = backoffDelaySec(failedAttempts, schedule);
  return delay === undefined ? undefined : now + delay * MS;
};

export type RetryPlan =
  | { readonly action: "retry"; readonly at: number }
  | { readonly action: "defer"; readonly at: number }
  | { readonly action: "fail" };

export interface RetryInput {
  /** Now in ms since epoch. */
  readonly now: number;
  /** Failed attempts so far, including the one that just failed. */
  readonly failedAttempts: number;
  /** The error text (code and message) of the failed attempt. */
  readonly error: string;
  /** True when retrying cannot help (unknown mailbox, invalid address): fail at once. */
  readonly permanent?: boolean;
  readonly schedule?: readonly number[];
  /** Zone whose midnight resets the daily quota. Default Europe/Vienna. */
  readonly timeZone?: string;
}

/**
 * What to do with a mail whose send just failed. Permanent errors fail at once. A quota error is deferred to the
 * next midnight in `timeZone` and does not use up an attempt. Everything else retries along the backoff schedule
 * and fails when the schedule is used up.
 */
export const planRetry = (input: RetryInput): RetryPlan => {
  if (input.permanent === true) return { action: "fail" };
  if (isQuotaError(input.error)) return { action: "defer", at: nextDayStart(input.now, input.timeZone ?? DEFAULT_TIME_ZONE) };
  const at = nextAttemptAt(input.now, input.failedAttempts, input.schedule);
  return at === undefined ? { action: "fail" } : { action: "retry", at };
};
