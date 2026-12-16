import { beforeAll, describe, expect, it } from "vitest";
import {
  confirmPayment, createFranzPay, createTestMerchant, createWebhookEndpoint, isPaid, newTestBuyer, payWithTestCard,
  type FranzPay, type TestBuyer, type TestMerchant,
} from "../src/franzpay/index.ts";

let merchant: TestMerchant;
let buyer: TestBuyer;
let shop: FranzPay;

beforeAll(async () => {
  [merchant, buyer] = await Promise.all([createTestMerchant({ name: "Shopkit Setup" }), newTestBuyer()]);
  shop = createFranzPay({ secretKey: merchant.secretKey });
});

describe("franzpay setup helpers (live)", () => {
  it("signs up a (Test) merchant with both keys and an account id", () => {
    expect(merchant.name).toBe("(Test) Shopkit Setup");
    expect(merchant.secretKey).toMatch(/^sk_/);
    expect(merchant.publishableKey).toMatch(/^pk_/);
    expect(merchant.accountId).toMatch(/^acct_/);
  });

  it("returns a buyer with a play card", () => {
    expect(buyer.card.number).toMatch(/^9476\d{12}$/);
    expect(buyer.card.cvc).toMatch(/^\d{3}$/);
    expect(buyer.card.exp_year).toBeGreaterThan(2025);
  });

  it("registers a webhook endpoint and returns the signing secret (by merchant and by key)", async () => {
    const byMerchant = await createWebhookEndpoint(merchant, {
      url: "https://example.com/franzpay/webhook", events: ["checkout.session.completed"],
    });
    expect(byMerchant.secret).toMatch(/^whsec_/);
    const byKey = await createWebhookEndpoint(merchant.secretKey, {
      url: "https://example.org/franzpay/webhook", events: ["checkout.session.completed"],
    });
    expect(byKey.id).not.toBe(byMerchant.id);
  });

  it("creates a real checkout session and pays it with the buyer's test card", async () => {
    const reference = `setup-${Date.now()}`;
    const session = await shop.createCheckoutSession({
      lineItems: [{ name: "Postcard", unit_amount: 1250, quantity: 2 }],
      successUrl: "https://shop.example/thanks?session={CHECKOUT_SESSION_ID}", cancelUrl: "https://shop.example/cart",
      clientReferenceId: reference,
    });
    expect(isPaid(session)).toBe(false);
    const paid = await payWithTestCard({ sessionId: session.id, card: buyer.card });
    expect(paid.payment_status).toBe("paid");
    const confirmed = await confirmPayment(shop, session.id, { amount: 2500, reference });
    expect(isPaid(confirmed)).toBe(true);
  });

  it("fails with a KitError and a fix for a bad name and a wrong card", async () => {
    await expect(createTestMerchant({ name: "  " })).rejects.toMatchObject({ code: "franzpay_bad_name" });
    const session = await shop.createCheckoutSession({
      lineItems: [{ name: "Postcard", unit_amount: 100, quantity: 1 }],
      successUrl: "https://shop.example/t", cancelUrl: "https://shop.example/c", clientReferenceId: `bad-${Date.now()}`,
    });
    const wrong = { ...buyer.card, cvc: buyer.card.cvc === "999" ? "998" : "999" };
    await expect(payWithTestCard({ sessionId: session.id, card: wrong })).rejects.toMatchObject({
      code: expect.stringMatching(/^franzpay_/) as string, fix: expect.any(String) as string,
    });
  });
});
