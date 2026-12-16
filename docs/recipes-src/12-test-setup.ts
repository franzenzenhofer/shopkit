import { beforeAll, describe, expect, it } from "vitest";
import {
  confirmPayment, createFranzPay, createTestMerchant, newTestBuyer, payWithTestCard,
} from "../../src/franzpay/index.ts";
import type { FranzPay, TestBuyer } from "../../src/franzpay/index.ts";

let shop: FranzPay;
let buyer: TestBuyer;

// One signup per test file: FranzPay allows about 40 signups per hour per IP address.
beforeAll(async () => {
  const merchant = await createTestMerchant({ name: "Recipe Shop" });
  shop = createFranzPay({ secretKey: merchant.secretKey });
  buyer = await newTestBuyer();
});

describe("checkout with play money", () => {
  it("pays a session with the buyer's test card and confirms it", async () => {
    const reference = `ord-${Date.now()}`;
    const session = await shop.createCheckoutSession({
      lineItems: [{ name: "Green tea", unit_amount: 890, quantity: 2 }],
      successUrl: "https://shop.example.com/thanks", cancelUrl: "https://shop.example.com/cart",
      clientReferenceId: reference,
    });
    const paid = await payWithTestCard({ sessionId: session.id, card: buyer.card });
    expect(paid.payment_status).toBe("paid");
    await confirmPayment(shop, session.id, { amount: 1780, reference });
  });
});
