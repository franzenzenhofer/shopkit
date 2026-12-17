# Recipes: composing shopkit

Short compositions for coding agents. They show how the modules fit together; the pages, the data model and the
wording are yours. All amounts are integer cents. Every snippet is compiled from `docs/recipes-src/NN-*.ts`
(`node scripts/check-recipes.mjs` keeps this file identical to those sources; `env` is your Worker/Node environment).

Recipes 1, 2, 4, 5 and 9 share one order shape: `OrderState` (`status`, `total`, `refunded`) plus your own fields.

## 1. Cart to FranzPay checkout (any server: Workers, Node, Deno)
```ts
import { addItem, cartTotals, emptyCart } from "@franzai/shopkit/cart";
import { newId } from "@franzai/shopkit/codes";
import { fail } from "@franzai/shopkit/errors";
import { createFranzPay } from "@franzai/shopkit/franzpay";

const franzpay = createFranzPay({ secretKey: env.FRANZPAY_SECRET_KEY });

export const startCheckout = async () => {
  const cart = addItem(emptyCart(), { id: "tea", name: "Green tea", unitPrice: 890, rateBp: 1000 }, 2);
  const totals = cartTotals(cart);
  const orderId = newId("ord");
  // the shape recipes 2, 4, 5 and 9 work on (an OrderState plus your own fields)
  const order = { id: orderId, lines: totals.lines, total: totals.gross, refunded: 0, status: "awaiting_payment" as const };
  // save `order` in YOUR store first
  const session = await franzpay.createCheckoutSession({
    lineItems: cart.lines.map((l) => ({ name: l.name, unit_amount: l.unitPrice, quantity: l.quantity })),
    clientReferenceId: orderId,
    // FranzPay replaces {CHECKOUT_SESSION_ID}: the success page then knows which session to confirm (recipe 2)
    successUrl: `https://shop.example.com/orders/${orderId}?session_id={CHECKOUT_SESSION_ID}`,
    cancelUrl: `https://shop.example.com/orders/${orderId}?from=cancel`,
    idempotencyKey: `checkout-${orderId}`,
  });
  const url = session.url ?? fail({ code: "no_checkout_url", message: "FranzPay returned no checkout URL.", fix: "Retry." });
  return { order, url }; // redirect the buyer to `url`
};
```

## 2. Mark paid only after FranzPay confirms (success page AND webhook)
```ts
import { confirmPayment, createFranzPay, verifyWebhook } from "@franzai/shopkit/franzpay";
import { allowedEvents, transition } from "@franzai/shopkit/orders";
import type { OrderState } from "@franzai/shopkit/orders";

interface ShopOrder extends OrderState {
  readonly id: string;
  readonly paymentId?: string | null;
}

const franzpay = createFranzPay({ secretKey: env.FRANZPAY_SECRET_KEY });

/** Success page AND webhook end here. `order` is the one YOU loaded; save the result. Safe to run twice. */
export const confirmAndPay = async (sessionId: string, order: ShopOrder): Promise<ShopOrder> => {
  if (!allowedEvents(order).includes("pay")) return order; // already paid: a second delivery changes nothing
  const session = await confirmPayment(franzpay, sessionId, { amount: order.total, reference: order.id }); // throws if not paid / wrong
  return { ...transition(order, { type: "pay" }), paymentId: session.payment }; // recipe 5 needs paymentId for refunds
};

/** Webhook: verify the signature, then confirm with FranzPay itself. `order` is the one YOU loaded for this event. */
export const onWebhook = async (request: Request, order: ShopOrder): Promise<ShopOrder> => {
  const event = await verifyWebhook({
    payload: await request.text(),
    header: request.headers.get("FranzPay-Signature"),
    secret: env.FRANZPAY_WEBHOOK_SECRET,
  });
  if (event.type !== "checkout.session.completed") return order; // only this event carries a session id
  return confirmAndPay(event.data.object.id, order);
};
```

## 3. Sell vouchers
```ts
import { issueVoucher, redeem } from "@franzai/shopkit/vouchers";

const { voucher, event } = issueVoucher({ amount: 5000, currency: "EUR", now: Date.now(), validityDays: 3 * 365 });
// store voucher + event (audit log); later at the till:
const after = redeem(voucher, 1250, Date.now(), "till 1"); // { voucher, event }; partial redemption, expiry checked

export const balanceAfter = after.voucher.balance; // 3750
export const issued = event;
```

## 4. Bank transfer as a second payment method
```ts
import { bankInstructions, matchTransfer, transferReference } from "@franzai/shopkit/bank-transfer";
import { allowedEvents, transition } from "@franzai/shopkit/orders";
import type { OrderState } from "@franzai/shopkit/orders";

interface ShopOrder extends OrderState {
  readonly number: string;
}

export const instructionsFor = (order: ShopOrder) =>
  bankInstructions({
    iban: "AT61 1904 3002 3457 3201", bic: "BKAUATWW", holder: "My Shop",
    amount: order.total, reference: transferReference(order.number), dueDays: 14,
  });
// show/mail the instructions; when the transfer arrives an admin enters the amount received:

export const onTransferReceived = (order: ShopOrder, received: number): ShopOrder => {
  if (!allowedEvents(order).includes("pay")) return order; // already released: a second click changes nothing
  const match = matchTransfer(order.total, received); // { matches, difference }, exact cents
  return match.matches ? transition(order, { type: "pay" }) : order; // else show match.difference to the admin
};
```

## 5. Refund
```ts
import { createFranzPay } from "@franzai/shopkit/franzpay";
import { canRefund, refundableAmount, transition } from "@franzai/shopkit/orders";
import type { OrderState } from "@franzai/shopkit/orders";

interface ShopOrder extends OrderState {
  readonly id: string;
  /** The `pi_...` id you saved from the paid session (`session.payment`). */
  readonly paymentId: string;
}

const franzpay = createFranzPay({ secretKey: env.FRANZPAY_SECRET_KEY });

export const refundOrder = async (order: ShopOrder, requested: number): Promise<ShopOrder> => {
  if (!canRefund(order)) return order;
  const amount = Math.min(requested, refundableAmount(order));
  // `refunded` is part of the key: a retry stays one refund, a second refund of the same amount is a new one
  const idempotencyKey = `refund-${order.id}-${order.refunded}-${amount}`;
  await franzpay.createRefund({ payment: order.paymentId, amount, reason: "requested_by_customer", idempotencyKey });
  return transition(order, { type: "refund", amount }); // partially_refunded or refunded
};
```

## 6. Transactional mail
```ts
import { cloudflareTransport, renderTemplate } from "@franzai/shopkit/mail";

export const sendPaidMail = async (orderNumber: string, buyerEmail: string): Promise<string> => {
  const template = "Hi {{name}}, your order {{order}} is paid.";
  const vars = { name: "Ana", order: orderNumber };
  const sent = await cloudflareTransport(env.EMAIL).send({
    from: { address: "shop@example.com", name: "My Shop" },
    to: buyerEmail,
    subject: `Order ${orderNumber}`,
    text: renderTemplate(template, vars),
    html: `<p>${renderTemplate(template, vars, { html: true })}</p>`,
  });
  return sent.messageId;
};
```

## 7. An AI helper that may not move money alone
```ts
import { createOpenRouter, defineTool, guardMoneyAction, runAgent } from "@franzai/shopkit/ai";

interface RefundArgs {
  readonly orderId: string;
  readonly amount: number;
}

export const answerSupport = async (
  question: string, refund: (orderId: string, amount: number) => Promise<unknown>,
): Promise<string> => {
  const refundTool = guardMoneyAction({ limit: 2500, amountOf: (args) => (args as RefundArgs).amount })(
    defineTool<RefundArgs>({
      name: "refund_order",
      description: "Refund part of an order",
      parameters: {
        type: "object", required: ["orderId", "amount"],
        properties: { orderId: { type: "string" }, amount: { type: "integer", minimum: 1 } },
      },
      run: (args) => refund(args.orderId, args.amount),
    }),
  );
  const result = await runAgent({
    client: createOpenRouter({ apiKey: env.OPENROUTER_API_KEY }),
    system: "You are the shop's support agent.",
    messages: [{ role: "user", content: question }],
    tools: [refundTool],
    maxSteps: 5,
  });
  // result.steps[n].needsApproval is true when the amount was above the limit: route it to a person
  return result.text;
};
```
Above the limit the tool does not run: it returns an approval request and the step is flagged `needsApproval`.

## 8. A Cloudflare Worker cart API (KV for carts, D1 for orders)
Carts live in `kvStore` (cheap, eventually consistent); orders live in `sqlStore` (strict versions). The price always
comes from your catalog, never from the request. Errors become JSON answers through `errorResponse`.
```ts
import { addItem, cartTotals, emptyCart } from "@franzai/shopkit/cart";
import type { Cart, CartTotals } from "@franzai/shopkit/cart";
import { priceOf, skuFor } from "@franzai/shopkit/catalog";
import type { Product } from "@franzai/shopkit/catalog";
import { newId } from "@franzai/shopkit/codes";
import { fail } from "@franzai/shopkit/errors";
import { errorResponse, json, readJson } from "@franzai/shopkit/http";
import type { OrderState } from "@franzai/shopkit/orders";
import { kvStore, sqlStore, update } from "@franzai/shopkit/store";
import type { D1Like, DocStore, KvNamespaceLike } from "@franzai/shopkit/store";

interface Env {
  readonly CARTS: KvNamespaceLike;
  readonly DB: D1Like;
}

interface StoredOrder extends OrderState {
  readonly id: string;
  readonly lines: CartTotals["lines"];
}

const products: Readonly<Record<string, Product>> = {
  tea: { slug: "tea", name: "Green tea", price: 890, rateBp: 1000, active: true },
};

const ADD_SCHEMA = {
  type: "object", required: ["slug", "quantity"], additionalProperties: false,
  properties: { slug: { type: "string", minLength: 1 }, quantity: { type: "integer", minimum: 1, maximum: 20 } },
};

const notFound = (): never => fail({ code: "not_found", status: 404, message: "No such route.", fix: "Use /cart." });

const cartAt = async (carts: DocStore<Cart>, id: string): Promise<Cart> =>
  (await carts.get(id))?.doc ?? fail({ code: "cart_not_found", status: 404, message: `No cart ${id}.`, fix: "Create one with POST /cart." });

const addToCart = async (request: Request, carts: DocStore<Cart>, id: string): Promise<Response> => {
  const body = await readJson<{ slug: string; quantity: number }>(request, ADD_SCHEMA);
  const product = products[body.slug] ?? fail({ code: "unknown_product", status: 404, message: `No product ${body.slug}.`, fix: "Use a slug from your catalog." });
  const priced = priceOf(product, skuFor(product.slug)); // the price comes from YOUR catalog, never from the request
  const saved = await update(carts, id, (current) => addItem(current ?? emptyCart(), priced, body.quantity, { maxQuantity: 20 }));
  return json(cartTotals(saved.doc));
};

const checkout = async (carts: DocStore<Cart>, orders: DocStore<StoredOrder>, id: string): Promise<Response> => {
  const totals = cartTotals(await cartAt(carts, id));
  if (totals.count === 0) fail({ code: "cart_empty", status: 400, message: "The cart is empty.", fix: "Add an item first." });
  const order: StoredOrder = { id: newId("ord"), status: "awaiting_payment", total: totals.gross, refunded: 0, lines: totals.lines };
  await orders.put(order.id, order, { expectedVersion: 0 }); // create only
  return json(order, { status: 201 });
};

const route = async (request: Request, env: Env): Promise<Response> => {
  const carts = kvStore<Cart>(env.CARTS, { prefix: "cart:" });
  const orders = sqlStore<StoredOrder>(env.DB, { table: "shop_orders" }); // strict versions for money
  const [, root, id, action] = new URL(request.url).pathname.split("/");
  const post = request.method === "POST";
  if (root !== "cart") return notFound();
  if (id === undefined && post) {
    const created = newId("cart");
    await carts.put(created, emptyCart(), { expectedVersion: 0 });
    return json({ id: created }, { status: 201 });
  }
  if (id === undefined) return notFound();
  if (action === undefined && request.method === "GET") return json(cartTotals(await cartAt(carts, id)));
  if (action === "items" && post) return addToCart(request, carts, id);
  if (action === "checkout" && post) return checkout(carts, orders, id);
  return notFound();
};

export default {
  fetch: async (request: Request, env: Env): Promise<Response> => {
    try {
      return await route(request, env);
    } catch (error) {
      return errorResponse(error);
    }
  },
};
```

## 9. Idempotent "mark paid" from the FranzPay webhook
`franzpayWebhookHandler` checks the signature on the raw body; if `onEvent` throws, FranzPay retries the delivery.
`update` retries on version conflicts, and a repeated delivery finds the order already paid.
```ts
import { fail } from "@franzai/shopkit/errors";
import { confirmPayment, createFranzPay } from "@franzai/shopkit/franzpay";
import { franzpayWebhookHandler } from "@franzai/shopkit/http";
import { allowedEvents, transition } from "@franzai/shopkit/orders";
import type { OrderState } from "@franzai/shopkit/orders";
import { kvStore, update } from "@franzai/shopkit/store";
import type { KvNamespaceLike } from "@franzai/shopkit/store";

interface ShopOrder extends OrderState {
  readonly id: string;
}

interface Env {
  readonly FRANZPAY_SECRET_KEY: string;
  readonly FRANZPAY_WEBHOOK_SECRET: string;
  readonly ORDERS: KvNamespaceLike;
}

const missing = (what: string): never => fail({ code: "webhook_unknown_order", message: `No order for ${what}.`,
  fix: "Check that checkout sessions are created with clientReferenceId = your order id." });

export default {
  fetch: (request: Request, env: Env): Promise<Response> => {
    const franzpay = createFranzPay({ secretKey: env.FRANZPAY_SECRET_KEY });
    const orders = kvStore<ShopOrder>(env.ORDERS, { prefix: "orders:" });
    return franzpayWebhookHandler({
      secret: env.FRANZPAY_WEBHOOK_SECRET,
      onEvent: async (event) => {
        if (event.type !== "checkout.session.completed") return;
        const sessionId = event.data.object.id;
        const reference = (await franzpay.getCheckoutSession(sessionId)).client_reference_id ?? missing(sessionId);
        const order = (await orders.get(reference))?.doc ?? missing(reference);
        await confirmPayment(franzpay, sessionId, { amount: order.total, reference }); // throws: FranzPay retries
        // idempotent: a second delivery finds the order already paid and changes nothing
        await update(orders, reference, (current) =>
          current === undefined ? missing(reference)
            : allowedEvents(current).includes("pay") ? transition(current, { type: "pay" }) : current);
      },
    })(request);
  },
};
```

## 10. Stock: reserve at checkout, commit when paid, release on cancel, expire by cron
Keep the inventory state in a strict store (`sqlStore`) so two buyers cannot take the last piece.
```ts
import { addItem, cartTotals, emptyCart } from "@franzai/shopkit/cart";
import { priceOf, skuFor } from "@franzai/shopkit/catalog";
import type { Product } from "@franzai/shopkit/catalog";
import { fail } from "@franzai/shopkit/errors";
import { commit, createInventory, expireReservations, release, reserve } from "@franzai/shopkit/inventory";
import type { InventoryState } from "@franzai/shopkit/inventory";
import { sqlStore, update } from "@franzai/shopkit/store";
import type { D1Like, DocStore } from "@franzai/shopkit/store";

const HOLD_MS = 15 * 60_000;
const STOCK_ID = "stock";

const needState = (state: InventoryState | undefined): InventoryState =>
  state ?? fail({ code: "stock_missing", message: "No stock record yet.", fix: "Run seedStock first." });

export const seedStock = (inventory: DocStore<InventoryState>): Promise<unknown> =>
  inventory.put(STOCK_ID, createInventory({ [skuFor("tea")]: 40 }), { expectedVersion: 0 });

/** At checkout: price from the catalog, then hold the pieces. Throws `out_of_stock` (409) when short. */
export const startCheckout = async (inventory: DocStore<InventoryState>, product: Product, quantity: number, orderId: string) => {
  const cart = addItem(emptyCart(), priceOf(product, skuFor(product.slug)), quantity);
  const now = Date.now();
  const expiresAt = now + HOLD_MS;
  await update(inventory, STOCK_ID, (state) => cart.lines.reduce(
    (next, line) => reserve(next, { sku: line.id, qty: line.quantity, orderId, expiresAt }, { now }).state, needState(state)));
  return { orderId, expiresAt, totals: cartTotals(cart) }; // create the payment session, then save the order
};

/** Paid: the pieces leave the shelf. Throws `inventory_reservation_expired` if the hold ran out first. */
export const onPaid = (inventory: DocStore<InventoryState>, orderId: string): Promise<unknown> =>
  update(inventory, STOCK_ID, (state) => commit(needState(state), orderId).state);

/** Cancelled by the buyer or the shop: the pieces are free again. */
export const onCancelled = (inventory: DocStore<InventoryState>, orderId: string): Promise<unknown> =>
  update(inventory, STOCK_ID, (state) => release(needState(state), orderId).state);

/** Cron trigger (every few minutes): drop the holds that ran out. */
export default {
  scheduled: async (_event: unknown, env: { readonly DB: D1Like }): Promise<void> => {
    const inventory = sqlStore<InventoryState>(env.DB, { table: "stock" }); // strict versions: no double selling
    await update(inventory, STOCK_ID, (state) => expireReservations(needState(state)).state);
  },
};
```

## 11. Product search endpoint
`searchProducts` ranks, `filterItems` narrows, `paginate` returns a page and an opaque cursor.
```ts
import { fail } from "@franzai/shopkit/errors";
import { errorResponse, json, pageParams } from "@franzai/shopkit/http";
import { filterItems, paginate, searchProducts, sortItems } from "@franzai/shopkit/search";
import type { Filter } from "@franzai/shopkit/search";

interface Listing {
  readonly slug: string;
  readonly name: string;
  readonly price: number;
}

/** GET /products?q=tee&max=2000&limit=20&cursor=... over the list you pass in (from your catalog or database). */
export const productsEndpoint = (request: Request, listings: readonly Listing[]): Response => {
  try {
    const url = new URL(request.url);
    const q = url.searchParams.get("q")?.trim() ?? "";
    const max = url.searchParams.get("max");
    const filters: Filter[] = [];
    if (max !== null) {
      if (!/^[0-9]+$/.test(max)) fail({ code: "bad_max", status: 400, message: `max must be whole cents, got '${max}'.`, fix: "Use ?max=2000." });
      filters.push({ field: "price", range: { max: Number(max) } });
    }
    const found = q === ""
      ? sortItems(listings, [{ field: "name" }])
      : searchProducts(listings, q, { fields: ["name", "slug"], weights: { name: 2 } }).map((hit) => hit.item); // best first
    const { limit, cursor } = pageParams(url, { maxLimit: 50 });
    const page = paginate(filterItems(found, filters), { limit, ...(cursor === undefined ? {} : { cursor }), keyOf: (item) => item.slug });
    return json({ items: page.items, nextCursor: page.nextCursor ?? null, total: page.total });
  } catch (error) {
    return errorResponse(error);
  }
};
```

## 12. Test setup with FranzPay play money
Signups are limited (about 40 per hour per IP address): create one merchant and one buyer per test file. Outside tests,
`npx shopkit franzpay-setup --name "My Shop" --webhook-url https://example.com/franzpay/webhook` creates the same
accounts and appends the keys to `.env`.
```ts
import { beforeAll, describe, expect, it } from "vitest";
import {
  confirmPayment, createFranzPay, createTestMerchant, newTestBuyer, payWithTestCard,
} from "@franzai/shopkit/franzpay";
import type { FranzPay, TestBuyer } from "@franzai/shopkit/franzpay";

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
```

Check every function's exact signature in `llms.md` before you copy a recipe.
