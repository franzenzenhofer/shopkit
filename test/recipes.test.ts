import { beforeAll, describe, expect, it } from "vitest";
import { createFranzPay, createTestMerchant, newTestBuyer, payWithTestCard } from "../src/franzpay/index.ts";
import type { FranzPay, TestBuyer } from "../src/franzpay/index.ts";
import { memoryStore } from "../src/store/index.ts";

type Recipes = typeof import("../docs/recipes-src/01-cart-to-franzpay.ts")
  & typeof import("../docs/recipes-src/02-confirm-before-paid.ts")
  & typeof import("../docs/recipes-src/04-bank-transfer.ts")
  & typeof import("../docs/recipes-src/05-refund.ts");

const GROSS = 1780;
let franzpay: FranzPay;
let buyer: TestBuyer;
let recipes: Recipes;

/** The recipes read `env` when they load, like a Worker: sign up first, then import them. */
beforeAll(async () => {
  const merchant = await createTestMerchant({ name: "Shopkit Recipes" });
  buyer = await newTestBuyer();
  franzpay = createFranzPay({ secretKey: merchant.secretKey });
  Object.assign(globalThis, { env: { FRANZPAY_SECRET_KEY: merchant.secretKey, FRANZPAY_WEBHOOK_SECRET: "whsec_unused" } });
  recipes = {
    ...await import("../docs/recipes-src/01-cart-to-franzpay.ts"), ...await import("../docs/recipes-src/02-confirm-before-paid.ts"),
    ...await import("../docs/recipes-src/04-bank-transfer.ts"), ...await import("../docs/recipes-src/05-refund.ts"),
  };
});

const sessionIdOf = (url: string): string => /cs_[A-Za-z0-9]+/.exec(url)?.[0] ?? "";

const paidOrder = async () => {
  const { order, url } = await recipes.startCheckout();
  const sessionId = sessionIdOf(url);
  await payWithTestCard({ sessionId, card: buyer.card });
  return { sessionId, order: await recipes.confirmAndPay(sessionId, order) };
};

describe("the documented recipes work together (live FranzPay)", () => {
  it("refuses an unpaid session, then marks the paid one once, also on a second delivery", async () => {
    const { order, url } = await recipes.startCheckout();
    await expect(recipes.confirmAndPay(sessionIdOf(url), order)).rejects.toMatchObject({ code: "payment_not_paid" });
    await payWithTestCard({ sessionId: sessionIdOf(url), card: buyer.card });
    const paid = await recipes.confirmAndPay(sessionIdOf(url), order);
    expect(paid).toMatchObject({ status: "paid", total: GROSS, refunded: 0 });
    expect(paid.paymentId).toMatch(/^pi_/);
    expect(await recipes.confirmAndPay(sessionIdOf(url), paid)).toBe(paid);
  });

  it("two partial refunds of the same amount are two refunds on both sides", async () => {
    const { order } = await paidOrder();
    const payable = { ...order, paymentId: order.paymentId as string };
    const orders = memoryStore<typeof payable>();
    await orders.put(order.id, payable);
    const saveAt = (expectedVersion: number) => (next: typeof payable) => orders.put(order.id, next, { expectedVersion });
    const first = await recipes.refundOrder(payable, 500, saveAt(1));
    await expect(recipes.refundOrder(payable, 300, saveAt(1))).rejects.toMatchObject({ code: "store_conflict" });
    const second = await recipes.refundOrder(first, 500, saveAt(2));
    const done = await recipes.refundOrder(second, GROSS, saveAt(3));
    const { data } = await franzpay.listPayments();
    const payment = data.find((p) => p.id === payable.paymentId);
    expect([first.refunded, second.refunded, done.refunded]).toEqual([500, 1000, GROSS]);
    expect(payment?.amount_refunded).toBe(GROSS);
    expect(done.status).toBe("refunded");
  });

  it("a bank transfer is released once, a second click changes nothing", () => {
    const order = { number: "1001", total: GROSS, refunded: 0, status: "awaiting_payment" as const };
    const paid = recipes.onTransferReceived(order, GROSS);
    expect(paid.status).toBe("paid");
    expect(recipes.onTransferReceived(paid, GROSS)).toBe(paid);
    expect(recipes.onTransferReceived(order, GROSS - 1)).toBe(order);
  });
});
