import { describe, expect, it } from "vitest";
import { isKitError } from "../src/errors/index.ts";
import {
  allowedEvents, ALLOWED_EVENTS, canRefund, isFinal, refundableAmount, transition, type OrderEvent, type OrderState,
  type OrderStatus,
} from "../src/orders/index.ts";

interface MyOrder extends OrderState { readonly id: string }

const order = (status: OrderStatus, refunded = 0): MyOrder => ({ id: "ord_1", status, total: 10000, refunded });

const errorOf = (fn: () => unknown) => {
  try { fn(); } catch (error) { if (isKitError(error)) return error; throw error; }
  return undefined;
};

describe("transition", () => {
  it("walks the happy path and keeps extra fields", () => {
    let current = order("pending");
    for (const type of ["request_payment", "pay", "fulfil"] as const) current = transition(current, { type });
    expect(current).toEqual({ id: "ord_1", status: "fulfilled", total: 10000, refunded: 0 });
  });
  it("allows paying and cancelling from pending", () => {
    expect(transition(order("pending"), { type: "pay" }).status).toBe("paid");
    expect(transition(order("awaiting_payment"), { type: "cancel" }).status).toBe("cancelled");
  });
  it("refunds partly then fully", () => {
    const part = transition(order("fulfilled"), { type: "refund", amount: 2500 });
    expect(part).toMatchObject({ status: "partially_refunded", refunded: 2500 });
    const more = transition(part, { type: "refund", amount: 1000 });
    expect(more).toMatchObject({ status: "partially_refunded", refunded: 3500 });
    expect(transition(more, { type: "refund" })).toMatchObject({ status: "refunded", refunded: 10000 });
  });
  it("rejects bad refund amounts", () => {
    for (const amount of [0, -5, 1.5, 10001]) {
      expect(errorOf(() => transition(order("paid"), { type: "refund", amount }))?.code).toBe("invalid_refund_amount");
    }
  });
  it("throws a clear KitError for every illegal pair in the table", () => {
    const events: readonly OrderEvent[] = [{ type: "request_payment" }, { type: "pay" }, { type: "fulfil" },
      { type: "cancel" }, { type: "refund", amount: 1 }];
    let illegalCount = 0;
    for (const status of Object.keys(ALLOWED_EVENTS) as OrderStatus[]) {
      for (const event of events) {
        if (ALLOWED_EVENTS[status].includes(event.type)) continue;
        const error = errorOf(() => transition(order(status), event));
        expect(error).toMatchObject({ code: "illegal_order_transition", status: 409 });
        expect(error?.fix.length).toBeGreaterThan(0);
        illegalCount += 1;
      }
    }
    expect(illegalCount).toBe(26);
  });
  it("does not change its input", () => {
    const start = order("paid");
    transition(start, { type: "fulfil" });
    expect(start.status).toBe("paid");
  });
});

describe("corrupt order state", () => {
  it("refuses a refund when refunded is negative (would exceed the total)", () => {
    const bad = order("paid", -500);
    expect(errorOf(() => transition(bad, { type: "refund", amount: 10500 }))?.code).toBe("invalid_order_state");
    expect(errorOf(() => refundableAmount(bad))?.code).toBe("invalid_order_state");
  });
  it("gives a KitError for an unknown status", () => {
    const bad = { ...order("paid"), status: "shipped" as OrderStatus };
    expect(errorOf(() => transition(bad, { type: "fulfil" }))?.code).toBe("invalid_order_state");
  });
});

describe("refund helpers", () => {
  it("knows what can be refunded", () => {
    expect(refundableAmount(order("paid"))).toBe(10000);
    expect(refundableAmount(order("partially_refunded", 4000))).toBe(6000);
    expect(refundableAmount(order("pending"))).toBe(0);
    expect(refundableAmount(order("refunded", 10000))).toBe(0);
    expect(canRefund(order("fulfilled"))).toBe(true);
    expect(canRefund(order("cancelled"))).toBe(false);
  });
  it("knows final states and allowed events", () => {
    expect(isFinal("cancelled")).toBe(true);
    expect(isFinal("refunded")).toBe(true);
    expect(isFinal("paid")).toBe(false);
    expect(allowedEvents(order("paid"))).toEqual(["fulfil", "refund"]);
    expect(errorOf(() => transition(order("cancelled"), { type: "pay" }))?.fix).toContain("final");
  });
});
