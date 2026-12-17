/** Recipes 3, 8, 9 and 10 run for real: workerd storage (miniflare) and FranzPay play money. */
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import cartApi from "../docs/recipes-src/08-worker-cart-api.ts";
import markPaid from "../docs/recipes-src/09-webhook-mark-paid.ts";
import { payWithVoucher, sellVoucher, type StoredVoucher } from "../docs/recipes-src/03-vouchers.ts";
import { onPaid, seedStock, startCheckout, type Stock } from "../docs/recipes-src/10-stock-reservation.ts";
import { createFranzPay, createTestMerchant, newTestBuyer, payWithTestCard, signWebhook } from "../src/franzpay/index.ts";
import type { TestBuyer } from "../src/franzpay/index.ts";
import type { OrderState } from "../src/orders/index.ts";
import { ensureTable, kvStore, memoryStore, sqlStore } from "../src/store/index.ts";
import type { D1Like, KvNamespaceLike } from "../src/store/index.ts";
import type { Cart } from "../src/cart/index.ts";

type Order = OrderState & { readonly id: string; readonly paymentId?: string | null };

let mf: Miniflare;
let env: { CARTS: KvNamespaceLike; DB: D1Like };

beforeAll(async () => {
  mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: "export default { fetch() { return new Response('ok'); } }",
    compatibilityDate: "2026-12-01", kvNamespaces: ["KV"], d1Databases: ["DB"] }));
  await mf.ready;
  env = { CARTS: (await mf.getKVNamespace("KV")) as unknown as KvNamespaceLike, DB: (await mf.getD1Database("DB")) as unknown as D1Like };
  await ensureTable(env.DB, { table: "shop_orders" });
}, 120_000);

afterAll(async () => {
  await mf?.dispose();
});

describe("recipe 3: vouchers", () => {
  it("two tills at the same moment cannot spend the same money", async () => {
    const vouchers = memoryStore<StoredVoucher>();
    const { code } = await sellVoucher(vouchers, 5000);
    const tills = await Promise.allSettled(["a", "b"].map((requestId) => payWithVoucher(vouchers, { code, amount: 5000, requestId })));
    expect(tills.map((till) => till.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((await vouchers.get(code))?.doc.balance).toBe(0);
  });

  it("a till that sends its request again is charged once", async () => {
    const vouchers = memoryStore<StoredVoucher>();
    const { code } = await sellVoucher(vouchers, 5000);
    const request = { code, amount: 1000, requestId: "sale-1" };
    expect([await payWithVoucher(vouchers, request), await payWithVoucher(vouchers, request)]).toEqual([4000, 4000]);
  });
});

describe("recipe 8: cart API", () => {
  const call = (path: string, body?: unknown) => cartApi.fetch(new Request(`https://shop.example.com${path}`, { method: "POST",
    headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), env);

  it("sells what is on sale at today's price, once per cart", async () => {
    const { id } = await (await call("/cart")).json() as { id: string };
    expect((await call(`/cart/${id}/items`, { slug: "tea", quantity: 2 })).status).toBe(200);
    const carts = kvStore<Cart>(env.CARTS, { prefix: "cart:" });
    const cart = (await carts.get(id))?.doc as Cart;
    await carts.put(id, { lines: cart.lines.map((line) => ({ ...line, unitPrice: 1 })) });
    const order = await call(`/cart/${id}/checkout`);
    expect(order.status).toBe(201);
    expect(await order.json()).toMatchObject({ total: 1780, status: "awaiting_payment" });
    expect((await call(`/cart/${id}/checkout`)).status).toBe(409);
  });

  it("refuses unknown products, inherited names, unknown carts and goods off sale", async () => {
    const { id } = await (await call("/cart")).json() as { id: string };
    expect((await call(`/cart/${id}/items`, { slug: "constructor", quantity: 1 })).status).toBe(404);
    expect((await call("/cart/cart_made_up/items", { slug: "tea", quantity: 1 })).status).toBe(404);
    await kvStore<Cart>(env.CARTS, { prefix: "cart:" }).put(id, { lines: [{ id: "OLD", name: "Old", unitPrice: 5, quantity: 1 }] });
    expect((await call(`/cart/${id}/checkout`)).status).toBe(400);
  });
});

describe("recipe 9: webhook marks paid (live FranzPay)", () => {
  const secret = "whsec_recipe_nine";
  let buyer: TestBuyer;
  let secretKey: string;

  beforeAll(async () => {
    secretKey = (await createTestMerchant({ name: "Shopkit Worker" })).secretKey;
    buyer = await newTestBuyer();
  });

  const deliver = async (reference: string, status: OrderState["status"]) => {
    const orders = sqlStore<Order>(env.DB, { table: "shop_orders" });
    await orders.put(reference, { id: reference, total: 890, refunded: 0, status });
    const session = await createFranzPay({ secretKey }).createCheckoutSession({ clientReferenceId: reference,
      lineItems: [{ name: "Tea", unit_amount: 890, quantity: 1 }], successUrl: "https://shop.example.com", cancelUrl: "https://shop.example.com" });
    await payWithTestCard({ sessionId: session.id, card: buyer.card });
    const body = JSON.stringify({ id: "evt_1", type: "checkout.session.completed", data: { object: { id: session.id } } });
    const send = async () => markPaid.fetch(new Request("https://shop.example.com/hook", { method: "POST", body,
      headers: { "franzpay-signature": await signWebhook(secret, body, Math.floor(Date.now() / 1000)) } }),
    { FRANZPAY_SECRET_KEY: secretKey, FRANZPAY_WEBHOOK_SECRET: secret, DB: env.DB });
    return { send, order: async () => (await orders.get(reference))?.doc };
  };

  it("saves the payment id once", async () => {
    const { send, order } = await deliver("ord_open", "awaiting_payment");
    expect([(await send()).status, (await send()).status]).toEqual([200, 200]);
    expect(await order()).toMatchObject({ status: "paid", paymentId: expect.stringMatching(/^pi_/) });
  });

  it("reports money for a cancelled order instead of ignoring it", async () => {
    const { send, order } = await deliver("ord_closed", "cancelled");
    expect((await send()).status).toBeGreaterThanOrEqual(400);
    expect((await order())?.status).toBe("cancelled");
  });
});

describe("recipe 10: stock", () => {
  const tea = { slug: "tea", name: "Green tea", price: 890, rateBp: 1000, active: true };
  it("a late payment takes the pieces if they are there and says so if not", async () => {
    const inventory = memoryStore<Stock>();
    await seedStock(inventory);
    await startCheckout(inventory, tea, 30, "o1");
    expect(await onPaid(inventory, "o1", [{ sku: "TEA", qty: 30 }])).toBe(true);
    expect(await onPaid(inventory, "o1", [{ sku: "TEA", qty: 30 }])).toBe(true); // the same message again
    expect((await inventory.get("stock"))?.doc.inventory.stock["TEA"]).toBe(10);
    expect(await onPaid(inventory, "late", [{ sku: "TEA", qty: 10 }])).toBe(true);
    expect(await onPaid(inventory, "too-late", [{ sku: "TEA", qty: 1 }])).toBe(false);
    expect((await inventory.get("stock"))?.doc.inventory.stock["TEA"]).toBe(0);
  });
});
