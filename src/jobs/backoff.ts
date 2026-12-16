import { fail } from "../errors/index.ts";

export interface BackoffPolicy {
  /** Delay after the first failed attempt, in seconds. */
  readonly baseSeconds: number;
  /** Each further failure multiplies the delay by this factor. */
  readonly factor: number;
  /** The delay never grows beyond this. */
  readonly maxSeconds: number;
  /** After this many attempts the job is given up (dead). */
  readonly maxAttempts: number;
}

/** 1 minute, 5 minutes, 25 minutes, 2 hours, then dead after the 5th attempt. */
export const DEFAULT_BACKOFF: BackoffPolicy = { baseSeconds: 60, factor: 5, maxSeconds: 7200, maxAttempts: 5 };

/** Seconds to wait after `attempt` failed attempts (1 = after the first failure). */
export const backoffSeconds = (attempt: number, policy: BackoffPolicy = DEFAULT_BACKOFF): number => {
  if (!Number.isInteger(attempt) || attempt < 1) {
    return fail({ code: "jobs.bad_attempt", message: `attempt must be an integer >= 1, got ${attempt}`,
      fix: "Pass the number of failed attempts so far, starting at 1." });
  }
  return Math.min(policy.maxSeconds, Math.round(policy.baseSeconds * policy.factor ** (attempt - 1)));
};

/** The whole schedule: the delay after each failed attempt that is still retried. */
export const backoffSchedule = (policy: BackoffPolicy = DEFAULT_BACKOFF): readonly number[] =>
  Array.from({ length: Math.max(0, policy.maxAttempts - 1) }, (_, i) => backoffSeconds(i + 1, policy));

/** Unix second of the next attempt after `attempt` failures, or null when the job is out of attempts. */
export const nextAttempt = (now: number, attempt: number, policy: BackoffPolicy = DEFAULT_BACKOFF): number | null =>
  attempt >= policy.maxAttempts ? null : now + backoffSeconds(attempt, policy);
