import { describe, expect, it } from "vitest";
import { isKitError } from "../src/errors/index.ts";
import {
  alreadyDone, backoffSchedule, backoffSeconds, claimDecision, dailyKey, DEFAULT_BACKOFF, idempotencyKey, newJob,
  nextAttempt, transition, utcDayKey,
} from "../src/jobs/index.ts";

describe("backoff", () => {
  it("default schedule is 1 min, 5 min, 25 min, 2 h", () => {
    expect(backoffSchedule()).toEqual([60, 300, 1500, 7200]);
  });
  it("caps at maxSeconds and respects a custom policy", () => {
    expect(backoffSeconds(10)).toBe(7200);
    const policy = { baseSeconds: 10, factor: 2, maxSeconds: 100, maxAttempts: 3 };
    expect(backoffSchedule(policy)).toEqual([10, 20]);
  });
  it("nextAttempt gives a unix time or null when attempts are used up", () => {
    expect(nextAttempt(1000, 1)).toBe(1060);
    expect(nextAttempt(1000, DEFAULT_BACKOFF.maxAttempts)).toBeNull();
  });
  it("rejects attempt 0 with a KitError", () => {
    try {
      backoffSeconds(0);
      expect.unreachable();
    } catch (error) {
      expect(isKitError(error) && error.code).toBe("jobs.bad_attempt");
    }
  });
});

describe("job state machine", () => {
  it("runs queued -> running -> done", () => {
    const running = transition(newJob(100), { type: "claim", leaseSeconds: 30 }, 100);
    expect(running).toEqual({ status: "running", attempts: 1, runAt: 100, leaseUntil: 130 });
    expect(transition(running, { type: "succeed" }, 110).status).toBe("done");
  });
  it("a failure schedules a retry after the backoff, then dead after the last attempt", () => {
    let job = newJob(0);
    let now = 0;
    for (let attempt = 1; attempt <= DEFAULT_BACKOFF.maxAttempts; attempt += 1) {
      job = transition(job, { type: "claim", leaseSeconds: 10 }, now);
      job = transition(job, { type: "fail" }, now);
      if (attempt < DEFAULT_BACKOFF.maxAttempts) {
        expect(job.status).toBe("failed");
        expect(job.runAt).toBe(now + backoffSeconds(attempt));
        now = job.runAt;
      }
    }
    expect(job.status).toBe("dead");
    expect(job.attempts).toBe(5);
    expect(transition(job, { type: "requeue" }, 9000)).toEqual({ status: "queued", attempts: 0, runAt: 9000, leaseUntil: null });
  });
  it("claimDecision: not due, leased, lease expired, finished", () => {
    expect(claimDecision(newJob(500), 100)).toEqual({ claimable: false, reason: "not_due" });
    const running = transition(newJob(0), { type: "claim", leaseSeconds: 60 }, 0);
    expect(claimDecision(running, 59)).toEqual({ claimable: false, reason: "leased" });
    expect(claimDecision(running, 60)).toEqual({ claimable: true, reason: "lease_expired" });
    expect(transition(running, { type: "claim", leaseSeconds: 60 }, 61).attempts).toBe(2);
    expect(claimDecision({ ...running, status: "done" }, 999).reason).toBe("finished");
  });
  it("illegal events throw a KitError with a fix", () => {
    expect(() => transition(newJob(0), { type: "succeed" }, 0)).toThrow(/cannot take event/);
    expect(() => transition(newJob(500), { type: "claim", leaseSeconds: 1 }, 0)).toThrow(/cannot take event/);
    expect(() => transition(newJob(0), { type: "requeue" }, 0)).toThrow(/cannot take event/);
  });
});

describe("keys", () => {
  it("is stable and collision free", () => {
    expect(idempotencyKey("order", 7)).toBe("order|7");
    expect(idempotencyKey("a|b", "c")).not.toBe(idempotencyKey("a", "b|c"));
    expect(idempotencyKey("a\\", "|b")).not.toBe(idempotencyKey("a", "\\|b"));
  });
  it("dailyKey repeats within a UTC day only", () => {
    const noon = Date.UTC(2026, 11, 16, 12) / 1000;
    expect(utcDayKey(noon)).toBe("2026-12-16");
    expect(dailyKey(noon, "digest")).toBe(dailyKey(noon + 3600, "digest"));
    expect(dailyKey(noon, "digest")).not.toBe(dailyKey(noon + 86_400, "digest"));
  });
  it("alreadyDone checks the seen set", () => {
    const seen = new Set([idempotencyKey("x", 1)]);
    expect(alreadyDone(seen, "x|1")).toBe(true);
    expect(alreadyDone(seen, "x|2")).toBe(false);
  });
});
