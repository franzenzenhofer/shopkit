import { describe, expect, it } from "vitest";
import { reconcile, type OrderRecord, type PaymentRecord } from "../src/reconcile/index.ts";

const NOW = 1_800_000_000;
const options = { now: NOW, staleAfterSeconds: 86_400, bankTransferDueSeconds: 14 * 86_400 };

const order = (over: Partial<OrderRecord> = {}): OrderRecord => ({
  id: "o1", status: "fulfilled", gross: 2500, sessionId: "s1", paymentId: null, paymentMethod: "card",
  created: NOW - 3600, ...over,
});
const payment = (over: Partial<PaymentRecord> = {}): PaymentRecord => ({
  id: "p1", amount: 2500, amountRefunded: 0, sessionId: "s1", orderRef: "o1", created: NOW - 3500, ...over,
});

describe("reconcile", () => {
  it("a clean shop has no findings", () => {
    expect(reconcile([payment()], [order()], [], options)).toEqual([]);
  });
  it("paid but order still pending: refulfil", () => {
    const [f] = reconcile([payment()], [order({ status: "pending" })], [], options);
    expect(f).toMatchObject({ kind: "paid_not_fulfilled", severity: "high", action: "refulfil", orderId: "o1" });
  });
  it("treats awaiting_payment of the orders module like pending", () => {
    const [missed] = reconcile([payment()], [order({ status: "awaiting_payment" })], [], options);
    expect(missed).toMatchObject({ kind: "paid_not_fulfilled", action: "refulfil" });
    const [stale] = reconcile([], [order({ status: "awaiting_payment", created: NOW - 2 * 86_400 })], [], options);
    expect(stale).toMatchObject({ kind: "stale_pending" });
    const [manual] = reconcile([], [order({ status: "awaiting_payment", paymentMethod: "bank_transfer", created: NOW - 15 * 86_400 })], [], options);
    expect(manual).toMatchObject({ kind: "overdue_bank_transfer" });
  });
  it("money for a cancelled order is investigated", () => {
    const [f] = reconcile([payment()], [order({ status: "cancelled" })], [], options);
    expect(f).toMatchObject({ kind: "paid_not_fulfilled", action: "investigate" });
  });
  it("payment without any order", () => {
    const [f] = reconcile([payment({ id: "p9", sessionId: "zz", orderRef: null })], [], [], options);
    expect(f).toMatchObject({ kind: "payment_without_order", paymentIds: ["p9"], actualAmount: 2500 });
  });
  it("amount mismatch", () => {
    const [f] = reconcile([payment({ amount: 2000 })], [order()], [], options);
    expect(f).toMatchObject({ kind: "amount_mismatch", expectedAmount: 2500, actualAmount: 2000 });
  });
  it("double payment suggests refunding the duplicate", () => {
    const dup = payment({ id: "p2", sessionId: "s2", created: NOW - 3000 });
    const found = reconcile([payment(), dup], [order()], [], options);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ kind: "double_payment", action: "refund_duplicate", paymentIds: ["p2"] });
  });
  it("refund mismatch between provider and shop", () => {
    const [f] = reconcile([payment({ amountRefunded: 500 })], [order()], [{ orderId: "o1", amount: 300 }], options);
    expect(f).toMatchObject({ kind: "refund_mismatch", severity: "medium", expectedAmount: 300, actualAmount: 500 });
    expect(reconcile([payment({ amountRefunded: 300 })], [order()], [{ orderId: "o1", amount: 300 }], options)).toEqual([]);
  });
  it("stale pending order without payment", () => {
    const [f] = reconcile([], [order({ status: "pending", created: NOW - 2 * 86_400 })], [], options);
    expect(f).toMatchObject({ kind: "stale_pending", severity: "low", action: "expire_order" });
    expect(reconcile([], [order({ status: "pending" })], [], options)).toEqual([]);
  });
  it("overdue bank transfer is reported, never compared with payments", () => {
    const manual = order({ id: "b1", status: "pending", sessionId: null, paymentMethod: "bank_transfer", created: NOW - 15 * 86_400 });
    const [f] = reconcile([], [manual], [], options);
    expect(f).toMatchObject({ kind: "overdue_bank_transfer", action: "remind_or_cancel", orderId: "b1" });
    expect(reconcile([], [{ ...manual, created: NOW - 86_400 }], [], options)).toEqual([]);
  });
  it("manualMethod is configurable", () => {
    const manual = order({ status: "pending", paymentMethod: "invoice", created: NOW - 20 * 86_400 });
    expect(reconcile([], [manual], [], { ...options, manualMethod: "invoice" })[0]?.kind).toBe("overdue_bank_transfer");
  });
  it("paid order with no payment", () => {
    expect(reconcile([], [order()], [], options)[0]).toMatchObject({ kind: "order_paid_without_payment" });
  });
  it("sorts by severity then key and is deterministic", () => {
    const orders = [order({ id: "o2", status: "pending", sessionId: "s2", created: NOW - 2 * 86_400 }),
      order({ status: "pending" })];
    const found = reconcile([payment()], orders, [], options);
    expect(found.map((f) => f.severity)).toEqual(["high", "low"]);
    expect(reconcile([payment()], orders, [], options)).toEqual(found);
  });
});
