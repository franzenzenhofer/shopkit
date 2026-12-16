import { describe, expect, it } from "vitest";
import {
  allowedEvents, approvalReason, approvalTransition, currentStatus, needsApproval, requestApproval,
  type ApprovalPolicy,
} from "../src/approvals/index.ts";

const policy: ApprovalPolicy = {
  maxAmount: 10_000, maxRecipients: 50, alwaysKinds: ["delete_customer"],
  perKind: { refund: { maxAmount: 2_000 }, newsletter: { maxRecipients: 500 } },
};

describe("policy", () => {
  it("small actions run alone", () => {
    expect(needsApproval(policy, { kind: "voucher", amount: 10_000, recipients: 50 })).toBe(false);
  });
  it("amount above the global limit", () => {
    expect(approvalReason(policy, { kind: "voucher", amount: 10_001 })).toBe("amount 10001 is above the limit 10000");
  });
  it("many recipients", () => {
    expect(needsApproval(policy, { kind: "mailing", recipients: 51 })).toBe(true);
  });
  it("always kinds and per-kind limits replace the global ones", () => {
    expect(needsApproval(policy, { kind: "delete_customer" })).toBe(true);
    expect(needsApproval(policy, { kind: "refund", amount: 2_001 })).toBe(true);
    expect(needsApproval(policy, { kind: "refund", amount: 1_999 })).toBe(false);
    expect(needsApproval(policy, { kind: "newsletter", recipients: 400 })).toBe(false);
    expect(needsApproval(policy, { kind: "newsletter", amount: 99_999, recipients: 400 })).toBe(false);
  });
});

describe("approval state machine", () => {
  const start = requestApproval(1000, 3600);
  it("pending -> approved -> executed", () => {
    const approved = approvalTransition(start, "approve", 1100);
    expect(approved).toMatchObject({ status: "approved", decidedAt: 1100 });
    expect(approvalTransition(approved, "execute", 1200)).toMatchObject({ status: "executed", executedAt: 1200 });
  });
  it("rejection is final", () => {
    const rejected = approvalTransition(start, "reject", 1100);
    expect(rejected.status).toBe("rejected");
    expect(() => approvalTransition(rejected, "approve", 1200)).toThrow(/cannot take 'approve'/);
  });
  it("a request past its expiry reads as expired and cannot be approved or executed", () => {
    expect(currentStatus(start, 4600)).toBe("expired");
    expect(() => approvalTransition(start, "approve", 4600)).toThrow(/expired/);
    const approved = approvalTransition(start, "approve", 1100);
    expect(() => approvalTransition(approved, "execute", 5000)).toThrow(/expired/);
    expect(approvalTransition(start, "expire", 4600).status).toBe("expired");
  });
  it("an executed approval cannot run twice", () => {
    const done = approvalTransition(approvalTransition(start, "approve", 1100), "execute", 1200);
    expect(() => approvalTransition(done, "execute", 1300)).toThrow(/executed/);
  });
  it("allowedEvents lists what is possible", () => {
    expect(allowedEvents(start, 1001)).toEqual(["approve", "reject", "expire"]);
    expect(allowedEvents(start, 9999)).toEqual([]);
  });
});
