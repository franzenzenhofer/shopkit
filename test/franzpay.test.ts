import { beforeAll, describe, expect, it } from "vitest";
import {
  confirmPayment, createFranzPay, isPaid, signWebhook, verifyWebhook, type CheckoutSession, type FranzPay,
} from "../src/franzpay/index.ts";

const API = "https://franzpay.franzai.com/v1";

interface Signup {
  readonly secret_key: string;
}

interface Card {
  readonly number: string;
  readonly cvc: string;
  readonly exp_month: number;
  readonly exp_year: number;
}

const json = async <T>(response: Response): Promise<T> => (await response.json()) as T;

const signup = async (name: string): Promise<string> => {
  const response = await fetch(`${API}/accounts`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }),
  });
  return (await json<Signup>(response)).secret_key;
};

const cardOf = async (secretKey: string): Promise<Card> => {
  const response = await fetch(`${API}/issuing/cards`, { headers: { authorization: `Bearer ${secretKey}` } });
  return (await json<{ data: Card[] }>(response)).data[0] as Card;
};

let shop: FranzPay;
let buyerCard: Card;
let run = 0;

const newSession = (amountEach: number, quantity: number): Promise<CheckoutSession> => {
  run += 1;
  const reference = `order-${Date.now()}-${run}`;
  return shop.createCheckoutSession({
    lineItems: [{ name: "Postcard", unit_amount: amountEach, quantity }],
    successUrl: "https://shop.example/thanks?session={CHECKOUT_SESSION_ID}", cancelUrl: "https://shop.example/cart",
    clientReferenceId: reference, metadata: { order: reference }, idempotencyKey: `checkout-${reference}`,
  });
};

const payWithCard = async (sessionId: string): Promise<void> => {
  const response = await fetch(`${API}/checkout/sessions/${sessionId}/pay_with_card`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(buyerCard),
  });
  expect(response.status).toBe(200);
};

beforeAll(async () => {
  const [merchantKey, buyerKey] = await Promise.all([signup("Shopkit Merchant (Test)"), signup("Shopkit Buyer (Test)")]);
  shop = createFranzPay({ secretKey: merchantKey });
  buyerCard = await cardOf(buyerKey);
});

describe("checkout, confirm, refund (live)", () => {
  it("creates an unpaid session, then confirms it after a card payment", async () => {
    const session = await newSession(500, 2);
    expect(session.id.startsWith("cs_")).toBe(true);
    expect(session.amount_total).toBe(1000);
    expect(isPaid(await shop.getCheckoutSession(session.id))).toBe(false);
    await expect(confirmPayment(shop, session.id, { amount: 1000, reference: session.client_reference_id as string }))
      .rejects.toMatchObject({ code: "payment_not_paid" });

    await payWithCard(session.id);
    const paid = await shop.getCheckoutSession(session.id);
    expect(isPaid(paid)).toBe(true);
    const confirmed = await confirmPayment(shop, session.id, { amount: 1000, reference: session.client_reference_id as string });
    expect(confirmed.payment).toMatch(/^pi_/);
  });

  it("rejects wrong amount and wrong reference", async () => {
    const session = await newSession(700, 1);
    await payWithCard(session.id);
    const reference = session.client_reference_id as string;
    await expect(confirmPayment(shop, session.id, { amount: 699, reference }))
      .rejects.toMatchObject({ code: "payment_amount_mismatch", details: { paid: 700, expected: 699 } });
    await expect(confirmPayment(shop, session.id, { amount: 700, reference: "other-order" }))
      .rejects.toMatchObject({ code: "payment_reference_mismatch" });
  });

  it("refunds partially and lists payments and events", async () => {
    const session = await newSession(900, 1);
    await payWithCard(session.id);
    const paid = await shop.getCheckoutSession(session.id);
    const refund = await shop.createRefund({
      payment: paid.payment as string, amount: 300, reason: "requested_by_customer", idempotencyKey: `refund-${session.id}`,
    });
    expect(refund.amount).toBe(300);
    expect(refund.status).toBe("succeeded");

    const payments = await shop.listPayments({ limit: 10 });
    const found = payments.data.find((payment) => payment.id === paid.payment);
    expect(found?.amount).toBe(900);
    expect(found?.amount_refunded).toBe(300);

    const events = await shop.listEvents({ type: "checkout.session.completed", limit: 10 });
    expect(events.data.some((event) => event.data.object.id === session.id)).toBe(true);
    const first = events.data[events.data.length - 1];
    const after = await shop.listEvents({ after: first?.id, limit: 10 });
    expect(after.data.every((event) => event.id !== first?.id)).toBe(true);
  });

  it("maps FranzPay errors to KitError", async () => {
    await expect(shop.getCheckoutSession("cs_doesnotexist")).rejects.toMatchObject({
      name: "KitError", status: 404, code: expect.stringMatching(/^franzpay_/), fix: expect.any(String),
    });
    await expect(shop.createRefund({ payment: "pi_nope", amount: 1 })).rejects.toMatchObject({ name: "KitError" });
  });

  it("fails early on a bad key and an unreachable host", async () => {
    expect(() => createFranzPay({ secretKey: "pk_fes_x" })).toThrow(expect.objectContaining({ code: "franzpay_bad_key" }));
    const dead = createFranzPay({ secretKey: "sk_fes_x", apiBase: "http://127.0.0.1:9/v1" });
    await expect(dead.getCheckoutSession("cs_x")).rejects.toMatchObject({ code: "franzpay_unreachable" });
  });
});

describe("verifyWebhook (real HMAC values)", () => {
  const secret = "whsec_testsecret";
  const payload = JSON.stringify({ id: "evt_1", type: "checkout.session.completed", data: { object: { id: "cs_1" } } });
  const nowMs = 1_800_000_000_000;
  const nowSeconds = nowMs / 1000;

  it("accepts a valid signature and returns the event", async () => {
    const header = await signWebhook(secret, payload, nowSeconds);
    const event = await verifyWebhook({ payload, header, secret, now: nowMs });
    expect(event.type).toBe("checkout.session.completed");
    expect(event.data.object.id).toBe("cs_1");
  });

  it("rejects a tampered body, wrong secret, missing and malformed headers", async () => {
    const header = await signWebhook(secret, payload, nowSeconds);
    await expect(verifyWebhook({ payload: payload.replace("cs_1", "cs_2"), header, secret, now: nowMs }))
      .rejects.toMatchObject({ code: "webhook_signature_invalid" });
    await expect(verifyWebhook({ payload, header, secret: "whsec_other", now: nowMs }))
      .rejects.toMatchObject({ code: "webhook_signature_invalid" });
    await expect(verifyWebhook({ payload, header: undefined, secret, now: nowMs }))
      .rejects.toMatchObject({ code: "webhook_signature_missing" });
    await expect(verifyWebhook({ payload, header: "garbage", secret, now: nowMs }))
      .rejects.toMatchObject({ code: "webhook_signature_malformed" });
  });

  it("rejects too old and honours toleranceSeconds", async () => {
    const header = await signWebhook(secret, payload, nowSeconds - 301);
    await expect(verifyWebhook({ payload, header, secret, now: nowMs })).rejects.toMatchObject({ code: "webhook_too_old" });
    const event = await verifyWebhook({ payload, header, secret, now: nowMs, toleranceSeconds: 600 });
    expect(event.id).toBe("evt_1");
  });
});
