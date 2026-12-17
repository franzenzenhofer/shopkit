import { fail } from "../errors/index.ts";
import { assertUnixSeconds } from "../time/index.ts";

export type ApprovalStatus = "pending" | "approved" | "rejected" | "executed" | "expired";

/** A request for a human decision. Times are unix seconds. */
export interface ApprovalState {
  readonly status: ApprovalStatus;
  readonly requestedAt: number;
  /** A pending request expires at this time; an approved one must be executed before it too. */
  readonly expiresAt: number;
  readonly decidedAt: number | null;
  readonly executedAt: number | null;
}

export type ApprovalEvent = "approve" | "reject" | "execute" | "expire";

/** A new pending request that expires `ttlSeconds` after `now`. */
export const requestApproval = (now: number, ttlSeconds: number): ApprovalState => {
  if (!(ttlSeconds > 0)) {
    fail({ code: "approvals.bad_ttl", message: `ttlSeconds ${String(ttlSeconds)} is not above 0.`, fix: "Pass seconds, for example 3600." });
  }
  return { status: "pending", requestedAt: assertUnixSeconds(now), expiresAt: assertUnixSeconds(now + ttlSeconds, "expiresAt"),
    decidedAt: null, executedAt: null };
};

const NEXT: Readonly<Record<ApprovalStatus, Partial<Record<ApprovalEvent, ApprovalStatus>>>> = {
  pending: { approve: "approved", reject: "rejected", expire: "expired" },
  approved: { execute: "executed", expire: "expired" },
  rejected: {}, executed: {}, expired: {},
};

/** The status as it is at `now`: a pending or approved request past its expiry reads as `expired`. */
export const currentStatus = (state: ApprovalState, now: number): ApprovalStatus =>
  (state.status === "pending" || state.status === "approved") && state.expiresAt <= assertUnixSeconds(now) ? "expired" : state.status;

/** Which events are allowed at `now`. */
export const allowedEvents = (state: ApprovalState, now: number): readonly ApprovalEvent[] =>
  (Object.keys(NEXT[currentStatus(state, now)]) as ApprovalEvent[]);

/**
 * pending -approve-> approved -execute-> executed; pending -reject-> rejected; pending/approved -expire-> expired.
 * Decisions are final. An approve or execute after the expiry time fails (the request is expired), so an old
 * approval can never run a stale action. `expire` persists the expiry of a pending or approved request.
 * Illegal moves throw a KitError.
 */
export const approvalTransition = (state: ApprovalState, event: ApprovalEvent, now: number): ApprovalState => {
  const status = event === "expire" ? state.status : currentStatus(state, now);
  const next = NEXT[status][event];
  if (next === undefined) {
    return fail({ code: "approvals.illegal_transition",
      message: `approval is ${status}; it cannot take '${event}'`,
      fix: "Check allowedEvents(state, now) first. A decision is final; ask for a new approval if it expired.",
      details: { status, event } });
  }
  return {
    ...state, status: next,
    decidedAt: event === "approve" || event === "reject" ? now : state.decidedAt,
    executedAt: event === "execute" ? now : state.executedAt,
  };
};
