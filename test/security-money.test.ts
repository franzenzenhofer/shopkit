/** One test per finding of the security review: money, vouchers, stock, payments. */
import { describe, expect, it } from "vitest";
import { defineTool, guardMoneyAction } from "../src/ai/index.ts";
import { cartTotals, repriceCart, validateCart } from "../src/cart/index.ts";
import { confirmPayment, createFranzPay, signWebhook, verifyWebhook, type CheckoutSession } from "../src/franzpay/index.ts";
import { available, createInventory, reserve } from "../src/inventory/index.ts";
import { buildCreditNote, buildInvoice, checkInvoice, epcQrPayload } from "../src/invoices/index.ts";
import { decimalString, scaleRound } from "../src/money/index.ts";
import { transition } from "../src/orders/index.ts";
import { applyPromotion } from "../src/promotions/index.ts";
import { reconcile } from "../src/reconcile/index.ts";
import { effectiveStatus, issueVoucher } from "../src/vouchers/index.ts";

const NOW = Date.UTC(2026, 11, 17);
const code = (value: string) => expect.objectContaining({ code: value });

describe("cart from the browser", () => {
  const catalog = new Map([["pot", { id: "pot", name: "Tea pot", unitPrice: 4900, rateBp: 2000 }]]);
  it("repriceCart keeps only id and quantity", () => {
    const own = validateCart({ lines: [{ id: "pot", name: "x", unitPrice: 1, quantity: 2 }] });
    expect(cartTotals(repriceCart(own, (id) => catalog.get(id))).gross).toBe(9800);
    expect(() => repriceCart({ lines: [{ id: "gone", name: "x", unitPrice: 1, quantity: 1 }] }, (id) => catalog.get(id)))
      .toThrow(code("cart_item_unknown"));
    expect(() => repriceCart(own, (id) => catalog.get(id), { maxQuantity: 1 })).toThrow();
  });
  it("a negative or fractional line never reaches the total", () => {
    for (const quantity of [-5, 0, 0.5, Number.NaN]) {
      expect(() => cartTotals({ lines: [{ id: "tea", name: "t", unitPrice: 890, quantity }] })).toThrow();
    }
  });
});

describe("AI money guard", () => {
  const run = (moved: number[]) => defineTool<{ cents?: number }>({ name: "refund", description: "r",
    parameters: { type: "object", properties: { cents: { type: "integer" } } }, run: (a) => moved.push(a.cents ?? 1e9) });
  const amountOf = (a: unknown) => (a as { cents?: number }).cents;
  it("adds up small amounts, also in parallel and over two tools", async () => {
    const moved: number[] = [];
    const guard = guardMoneyAction({ limit: 2500, amountOf });
    const tools = [guard(run(moved)), guard(run(moved))];
    await Promise.all(Array.from({ length: 20 }, (_, i) => tools[i % 2]?.run({ cents: 1000 })));
    expect(moved).toEqual([1000, 1000]);
  });
  it("counts what was moved before and asks when no amount is given", async () => {
    const moved: number[] = [];
    expect(await guardMoneyAction({ limit: 2500, amountOf, movedBefore: 2000 })(run(moved)).run({ cents: 501 }))
      .toMatchObject({ status: "needs_approval", amount: 501 });
    expect(await guardMoneyAction({ limit: 2500, amountOf })(run(moved)).run({})).toMatchObject({ status: "needs_approval", amount: null });
    expect(moved).toEqual([]);
  });
});

describe("promotions and vouchers", () => {
  const lines = [{ id: "a", gross: 1000, rateBp: 2000 }];
  const promo = { code: "ONCE", kind: "fixed", value: 500 } as const;
  it("a use limit without a count throws instead of never applying", () => {
    expect(() => applyPromotion({ lines }, { ...promo, maxUses: 1 }, { now: NOW })).toThrow(code("promo_usage_missing"));
    expect(() => applyPromotion({ lines }, { ...promo, perCustomerLimit: 1 }, { now: NOW, usage: { totalUses: 0 } })).toThrow(code("promo_usage_missing"));
    expect(applyPromotion({ lines }, { ...promo, maxUses: 1 }, { now: NOW, usage: { totalUses: 1 } }).ok).toBe(false);
    expect(() => applyPromotion({ lines }, { ...promo, validTo: Number.NaN }, { now: NOW })).toThrow(code("promo_bad_definition"));
  });
  it("a voucher needs a real end date and a real clock", () => {
    const base = { amount: 1000, currency: "EUR" };
    expect(() => issueVoucher({ ...base, now: NOW, expiresAt: Number.NaN })).toThrow(code("invalid_time"));
    expect(() => issueVoucher({ ...base, now: Number.NaN, validityDays: 5 })).toThrow(code("invalid_time"));
    const { voucher } = issueVoucher({ ...base, now: NOW, validityDays: 5 });
    expect(() => effectiveStatus(voucher, Number.NaN)).toThrow(code("invalid_time"));
    expect(issueVoucher({ ...base, now: NOW, expiresAt: null }).voucher.expiresAt).toBeNull();
  });
});

describe("inventory", () => {
  it("names every object has are not products", () => {
    const state = createInventory({ a: 1 });
    for (const sku of ["constructor", "toString", "__proto__"]) {
      expect(() => reserve(state, { sku, qty: 9, orderId: "o", expiresAt: NOW + 1 }, { now: NOW })).toThrow(code("inventory_unknown_sku"));
    }
  });
  it("a broken clock does not free reserved pieces, one order has one end time", () => {
    const { state } = reserve(createInventory({ a: 1, b: 1 }), { sku: "a", qty: 1, orderId: "o", expiresAt: NOW + 10 }, { now: NOW });
    expect(() => available(state, "a", Number.NaN)).toThrow(code("inventory_invalid_time"));
    const both = reserve(state, { sku: "b", qty: 1, orderId: "o", expiresAt: NOW + 99 }, { now: NOW }).state;
    expect(both.reservations.map((r) => r.expiresAt)).toEqual([NOW + 10, NOW + 10]);
  });
});

describe("franzpay checks before any request", () => {
  const paid = { id: "cs_1", status: "complete", payment_status: "paid" } as CheckoutSession;
  const answers = (session: CheckoutSession) => ({ getCheckoutSession: async () => session });
  it("confirmPayment refuses missing expectations and another session", async () => {
    const nothing = { amount: undefined, reference: undefined } as unknown as { amount: number; reference: string };
    await expect(confirmPayment(answers(paid), "cs_1", nothing)).rejects.toMatchObject({ code: "payment_expected_invalid" });
    const other = { ...paid, id: "cs_2", amount_total: 5, client_reference_id: "r" } as CheckoutSession;
    await expect(confirmPayment(answers(other), "cs_1", { amount: 5, reference: "r" })).rejects.toMatchObject({ code: "payment_session_mismatch" });
  });
  it("a broken refund amount is not a full refund, ids and apiBase are checked", async () => {
    const shop = createFranzPay({ secretKey: "sk_fes_x", apiBase: "http://127.0.0.1:1/v1" });
    const broken = { payment: "pi_1", amount: undefined } as unknown as { payment: string; amount: number };
    await expect(shop.createRefund(broken)).rejects.toMatchObject({ code: "franzpay_bad_amount" });
    await expect(shop.createRefund({ payment: "pi_1", amount: Number.NaN })).rejects.toMatchObject({ code: "franzpay_bad_amount" });
    await expect(shop.getCheckoutSession("..")).rejects.toMatchObject({ code: "franzpay_bad_id" });
    const plain = createFranzPay({ secretKey: "sk_fes_x", apiBase: "http://example.com/v1" });
    await expect(plain.listPayments()).rejects.toMatchObject({ code: "franzpay_bad_api_base" });
  });
  it("an old webhook stays old with a broken clock or tolerance", async () => {
    const header = await signWebhook("whsec_x", "{}", NOW / 1000 - 9999);
    const input = { payload: "{}", header, secret: "whsec_x" };
    await expect(verifyWebhook({ ...input, now: Number.NaN })).rejects.toMatchObject({ code: "time_invalid" });
    await expect(verifyWebhook({ ...input, now: NOW, toleranceSeconds: Number.NaN })).rejects.toMatchObject({ code: "webhook_bad_tolerance" });
  });
});

describe("books", () => {
  const invoice = buildInvoice({ seller: { name: "S", address: "A" }, buyer: { name: "B", address: "B" }, number: "R1",
    issueDate: "2026-01-01", deliveryDate: "2026-01-01", currency: "EUR", reverseCharge: true,
    lines: [{ id: "1", description: "Tea", quantity: 1, unitGross: 10_000, rateBp: 2000 }] });
  it("a line is credited once, a small reverse charge invoice shows no VAT", () => {
    const line = { id: "1", gross: 10_000 };
    expect(() => buildCreditNote(invoice, { number: "G1", issueDate: "2026-01-02", lines: [line, line] })).toThrow(code("invoice_credit_line"));
    expect(checkInvoice(invoice).map((issue) => issue.field)).toContain("reverseCharge");
  });
  it("an empty refund amount is not a full refund", () => {
    const order = { status: "paid", total: 9900, refunded: 0 } as const;
    expect(() => transition(order, { type: "refund", amount: undefined } as unknown as { type: "refund" })).toThrow(code("invalid_refund_amount"));
    expect(transition(order, { type: "refund" }).refunded).toBe(9900);
  });
  it("the invoice QR code and the checkout agree on an IBAN that is too short", () => {
    expect(() => epcQrPayload({ name: "S", iban: "AT711904300234573", amount: 100 })).toThrow(code("epc_invalid"));
  });
  it("one decimal format, exact or refused", () => {
    expect([decimalString(-5), decimalString(1234, ",")]).toEqual(["-0.05", "12,34"]);
    expect(() => scaleRound(Number.MAX_SAFE_INTEGER, 10_000, 1)).toThrow(code("money_bad_scale"));
  });
  it("reconcile: one payment listed twice, split payments, too much refunded", () => {
    const options = { now: 1000, staleAfterSeconds: 10, bankTransferDueSeconds: 10 };
    const order = { id: "o1", status: "paid" as const, gross: 1000, sessionId: "s1", paymentId: null, paymentMethod: "card", created: 0 };
    const payment = { id: "p1", amount: 1000, amountRefunded: 0, sessionId: "s1", orderRef: "o1", created: 1 };
    expect(reconcile([payment, payment], [order], [], options)).toEqual([]);
    const split = reconcile([{ ...payment, amount: 600 }, { ...payment, id: "p2", sessionId: null, amount: 400 }], [order], [], options);
    expect(split.map((f) => f.action)).toEqual(["investigate", "investigate"]);
    expect(reconcile([{ ...payment, amountRefunded: 1500 }], [order], [{ orderId: "o1", amount: 1500 }], options)[0]?.kind).toBe("refund_mismatch");
    expect(() => reconcile([], [order], [], { ...options, now: Number.NaN })).toThrow(code("reconcile.bad_options"));
  });
});
