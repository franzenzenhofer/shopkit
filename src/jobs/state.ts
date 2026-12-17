import { fail } from "../errors/index.ts";
import { assertUnixSeconds } from "../time/index.ts";
import { DEFAULT_BACKOFF, nextAttempt, type BackoffPolicy } from "./backoff.ts";

export type JobStatus = "queued" | "running" | "done" | "failed" | "dead";

/** What the state machine needs of a job. Times are unix seconds. `attempts` counts claims. */
export interface JobState {
  readonly status: JobStatus;
  readonly attempts: number;
  /** Earliest time a queued or failed job may be claimed. */
  readonly runAt: number;
  /** While running: the lease ends here; after that another worker may take the job over. */
  readonly leaseUntil: number | null;
}

export type JobEvent =
  | { readonly type: "claim"; readonly leaseSeconds: number }
  | { readonly type: "succeed" }
  | { readonly type: "fail" }
  | { readonly type: "requeue" };

export interface ClaimDecision {
  readonly claimable: boolean;
  readonly reason: "due" | "lease_expired" | "not_due" | "leased" | "finished" | "attempts_used";
}

/** A new job, due at `runAt`. */
export const newJob = (runAt: number): JobState => ({ status: "queued", attempts: 0, runAt, leaseUntil: null });

/**
 * Can a worker claim this job now? queued/failed once due; running only after its lease ran out. `attempts_used`: the job
 * crashed its worker in every attempt; send it the event `fail`, which makes it `dead`.
 */
export const claimDecision = (job: JobState, now: number, policy: BackoffPolicy = DEFAULT_BACKOFF): ClaimDecision => {
  assertUnixSeconds(now);
  if (job.status === "done" || job.status === "dead") return { claimable: false, reason: "finished" };
  if (job.status === "running") {
    const expired = job.leaseUntil !== null && job.leaseUntil <= now;
    if (expired && job.attempts >= policy.maxAttempts) return { claimable: false, reason: "attempts_used" };
    return { claimable: expired, reason: expired ? "lease_expired" : "leased" };
  }
  return job.runAt <= now ? { claimable: true, reason: "due" } : { claimable: false, reason: "not_due" };
};

const illegal = (job: JobState, event: JobEvent): never =>
  fail({ code: "jobs.illegal_transition", message: `job in status '${job.status}' cannot take event '${event.type}'`,
    fix: "Check claimDecision before claim; only a running job can succeed or fail; only a dead job can be requeued.",
    details: { status: job.status, event: event.type } });

const failed = (job: JobState, now: number, policy: BackoffPolicy): JobState => {
  const at = nextAttempt(now, Math.max(job.attempts, 1), policy);
  return at === null
    ? { ...job, status: "dead", leaseUntil: null }
    : { ...job, status: "failed", runAt: at, leaseUntil: null };
};

/**
 * queued/failed -claim-> running (attempt counted, leased) -succeed-> done; -fail-> failed (retry after the backoff
 * delay) or dead after the last attempt; dead -requeue-> queued with attempts reset. An expired running lease can be
 * claimed again (the crashed attempt counts).
 */
export const transition = (job: JobState, event: JobEvent, now: number,
  policy: BackoffPolicy = DEFAULT_BACKOFF): JobState => {
  if (event.type === "requeue") {
    return job.status === "dead" ? { status: "queued", attempts: 0, runAt: now, leaseUntil: null } : illegal(job, event);
  }
  if (event.type === "claim") {
    if (!claimDecision(job, now, policy).claimable) return illegal(job, event);
    if (!Number.isFinite(event.leaseSeconds) || event.leaseSeconds <= 0) {
      return fail({ code: "jobs.bad_lease", message: `leaseSeconds ${String(event.leaseSeconds)} is not above 0.`,
        fix: "Pass how long one attempt may take, for example 60." });
    }
    return { ...job, status: "running", attempts: job.attempts + 1, leaseUntil: now + event.leaseSeconds };
  }
  if (job.status !== "running") return illegal(job, event);
  return event.type === "succeed" ? { ...job, status: "done", leaseUntil: null } : failed(job, now, policy);
};
