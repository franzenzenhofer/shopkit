import { fail } from "../errors/index.ts";
import { assertUnixSeconds } from "../time/index.ts";

/** Fixed-window counter: the window opens with the first hit and closes `windowSec` later. */
export interface RateState {
  readonly start: number;
  readonly count: number;
}

export interface RateDecision {
  readonly allowed: boolean;
  /** The state to store next (unchanged when the hit was refused). */
  readonly state: RateState;
  /** Seconds until the window closes; 0 when allowed. */
  readonly retryAfterSec: number;
}

export interface RateRule {
  readonly limit: number;
  readonly windowSec: number;
}

/**
 * Decides one hit at time `now` (unix seconds) against a fixed window of at most `rule.limit` hits per
 * `rule.windowSec`. Pure: load the state from your storage (undefined for a new key), store `decision.state` back.
 */
export const decideRateLimit = (state: RateState | undefined, now: number, rule: RateRule): RateDecision => {
  assertUnixSeconds(now);
  const { limit, windowSec } = rule;
  if (!Number.isInteger(limit) || limit < 0 || !Number.isFinite(windowSec) || windowSec <= 0) {
    fail({ code: "rate_limit_bad_rule", message: `Rate rule limit ${String(limit)} / window ${String(windowSec)}s is not valid.`,
      fix: "Use a whole limit of 0 or more and a window above 0 seconds." });
  }
  if (state === undefined || now >= state.start + windowSec) {
    return { allowed: limit > 0, state: { start: now, count: limit > 0 ? 1 : 0 }, retryAfterSec: limit > 0 ? 0 : windowSec };
  }
  if (state.count < limit) return { allowed: true, state: { start: state.start, count: state.count + 1 }, retryAfterSec: 0 };
  return { allowed: false, state, retryAfterSec: state.start + windowSec - now };
};

/** Compact text form of a state for storage. */
export const encodeRateState = (state: RateState): string => JSON.stringify(state);

/** Parses a stored state; undefined for anything that is not a valid state. */
export const decodeRateState = (text: string | undefined): RateState | undefined => {
  if (text === undefined) return undefined;
  try {
    const value = JSON.parse(text) as Partial<RateState>;
    return Number.isSafeInteger(value.start) && (value.start as number) >= 0
      && Number.isSafeInteger(value.count) && (value.count as number) >= 0
      ? { start: value.start as number, count: value.count as number }
      : undefined;
  } catch {
    return undefined;
  }
};
