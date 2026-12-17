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
import { fail } from "@franzai/shopkit/errors";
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
  if (order.paymentId != null) return order; // already paid: a second delivery changes nothing
  const session = await confirmPayment(franzpay, sessionId, { amount: order.total, reference: order.id }); // throws if not paid / wrong
  if (!allowedEvents(order).includes("pay")) { // for example cancelled while the buyer was on the payment page
    fail({ code: "paid_but_closed", status: 409, internal: true, message: `Order ${order.id} is ${order.status}, but ${session.payment} was paid.`,
      fix: "The money is there without an open order: tell a person, then refund it (recipe 5) or reopen the order." });
  }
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
import { fail } from "@franzai/shopkit/errors";
import { update } from "@franzai/shopkit/store";
import type { DocStore } from "@franzai/shopkit/store";
import { issueVoucher, redeem } from "@franzai/shopkit/vouchers";
import type { Voucher } from "@franzai/shopkit/vouchers";

/** The voucher plus the ids of the till requests that were already taken off it. */
export interface StoredVoucher extends Voucher {
  readonly requests: readonly string[];
}

/** Sell a voucher. `vouchers` is a strict store (`sqlStore`), never KV: a voucher is money. */
export const sellVoucher = async (vouchers: DocStore<StoredVoucher>, amount: number): Promise<Voucher> => {
  const { voucher } = issueVoucher({ amount, currency: "EUR", now: Date.now(), validityDays: 3 * 365 });
  await vouchers.put(voucher.code, { ...voucher, requests: [] }, { expectedVersion: 0 }); // create only: a code is never overwritten
  return voucher; // `issueVoucher` also returns an `event` for your audit log
};

export interface TillRequest {
  readonly code: string;
  readonly amount: number;
  /** One id per sale, made by the till. A retry sends the same id and is not charged again. */
  readonly requestId: string;
}

/** Take `amount` off at the till. Two tills at the same moment: `update` runs the second one again on the new balance. */
export const payWithVoucher = async (vouchers: DocStore<StoredVoucher>, { code, amount, requestId }: TillRequest): Promise<number> => {
  const saved = await update(vouchers, code, (voucher) => {
    if (voucher === undefined) return fail({ code: "voucher_unknown", status: 404, message: "No such voucher.", fix: "Check the code." });
    if (voucher.requests.includes(requestId)) return voucher;
    const { voucher: next } = redeem(voucher, amount, Date.now(), requestId); // partial redemption, expiry checked
    return { ...next, requests: [...voucher.requests, requestId] };
  });
  return saved.doc.balance;
};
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

/**
 * `save` writes the order with the version you loaded (`orders.put(id, next, { expectedVersion })`). It runs BEFORE the
 * money moves: of two refunds at the same moment the second one fails there and pays nothing out.
 */
export const refundOrder = async (
  order: ShopOrder, requested: number, save: (next: ShopOrder) => Promise<unknown>,
): Promise<ShopOrder> => {
  if (!canRefund(order)) return order;
  const amount = Math.min(requested, refundableAmount(order));
  const next = transition(order, { type: "refund", amount }); // checks the amount BEFORE any money moves
  await save(next);
  // `refunded` is part of the key: a retry stays one refund, a second refund of the same amount is a new one
  const idempotencyKey = `refund-${order.id}-${order.refunded}-${amount}`;
  await franzpay.createRefund({ payment: order.paymentId, amount, reason: "requested_by_customer", idempotencyKey });
  // if createRefund throws, the order says refunded but the money may still be there: send the same call again (same key),
  // or let `reconcile` find it (refund_mismatch)
  return next; // partially_refunded or refunded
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
import { fail } from "@franzai/shopkit/errors";

interface RefundArgs {
  readonly orderId: string;
  readonly amount: number;
}

export interface SupportChat {
  readonly question: string;
  /** Orders of the customer who is LOGGED IN, from your session, never from the chat. */
  readonly ownOrderIds: readonly string[];
  /** Cents the AI already refunded to this customer without a person, from your database. */
  readonly refundedByAi: number;
  readonly refund: (orderId: string, amount: number) => Promise<unknown>;
}

export const answerSupport = async (chat: SupportChat): Promise<string> => {
  // one guard per conversation: it adds up all refunds, so many small ones reach the limit too
  const guard = guardMoneyAction({ limit: 2500, movedBefore: chat.refundedByAi, amountOf: (args) => (args as RefundArgs).amount });
  const refundTool = guard(
    defineTool<RefundArgs>({
      name: "refund_order",
      description: "Refund part of an order",
      parameters: {
        type: "object", required: ["orderId", "amount"], additionalProperties: false,
        properties: { orderId: { type: "string" }, amount: { type: "integer", minimum: 1 } },
      },
      run: (args) => chat.ownOrderIds.includes(args.orderId) ? chat.refund(args.orderId, args.amount)
        : fail({ code: "not_your_order", message: "This order does not belong to the customer.", fix: "Ask for one of their own orders." }),
    }),
  );
  const result = await runAgent({
    client: createOpenRouter({ apiKey: env.OPENROUTER_API_KEY }),
    system: "You are the shop's support agent.",
    messages: [{ role: "user", content: chat.question }],
    tools: [refundTool],
    maxSteps: 5,
  });
  // result.steps[n].needsApproval is true when the limit was reached: route it to a person
  return result.text;
};
```
Above the limit the tool does not run: it returns an approval request and the step is flagged `needsApproval`.

## 8. A Cloudflare Worker cart API (KV for carts, D1 for orders)
Carts live in `kvStore` (cheap, eventually consistent); orders live in `sqlStore` (strict versions). The price always
comes from your catalog, never from the request. Errors become JSON answers through `errorResponse`.
```ts
import { addItem, cartTotals, repriceCart, emptyCart } from "@franzai/shopkit/cart";
import type { Cart, CartItemInput, CartTotals } from "@franzai/shopkit/cart";
import { isAvailable, priceOf, skuFor } from "@franzai/shopkit/catalog";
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

const products: ReadonlyMap<string, Product> = new Map([
  ["tea", { slug: "tea", name: "Green tea", price: 890, rateBp: 1000, active: true }],
]);

/** Today's price of a product that is on sale, undefined for everything else. */
const itemOf = (sku: string): CartItemInput | undefined => {
  const product = [...products.values()].find((candidate) => skuFor(candidate.slug) === sku);
  return product !== undefined && isAvailable(product, { variantId: sku }) ? priceOf(product, sku) : undefined;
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
  const product = products.get(body.slug);
  // the price comes from YOUR catalog, never from the request
  const priced = (product === undefined ? undefined : itemOf(skuFor(product.slug)))
    ?? fail({ code: "unknown_product", status: 404, message: "This product is not on sale.", fix: "Use a slug from your catalog." });
  await cartAt(carts, id); // only carts the server created
  const saved = await update(carts, id, (current) => addItem(current ?? emptyCart(), priced, body.quantity, { maxQuantity: 20 }));
  return json(cartTotals(saved.doc));
};

const checkout = async (carts: DocStore<Cart>, orders: DocStore<StoredOrder>, id: string): Promise<Response> => {
  const totals = cartTotals(repriceCart(await cartAt(carts, id), itemOf, { maxQuantity: 20 })); // today's prices, still on sale?
  if (totals.count === 0) fail({ code: "cart_empty", status: 400, message: "The cart is empty.", fix: "Add an item first." });
  const order: StoredOrder = { id: id.replace(/^cart/, "ord"), status: "awaiting_payment", total: totals.gross, refunded: 0, lines: totals.lines };
  await orders.put(order.id, order, { expectedVersion: 0 }); // create only: one cart is one order, a second click is a conflict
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
import { sqlStore, update } from "@franzai/shopkit/store";
import type { D1Like } from "@franzai/shopkit/store";

interface ShopOrder extends OrderState {
  readonly id: string;
  /** Set when paid; recipe 5 needs it for refunds. */
  readonly paymentId?: string | null;
}

interface Env {
  readonly FRANZPAY_SECRET_KEY: string;
  readonly FRANZPAY_WEBHOOK_SECRET: string;
  readonly DB: D1Like;
}

const missing = (what: string): never => fail({ code: "webhook_unknown_order", message: `No order for ${what}.`,
  fix: "Check that checkout sessions are created with clientReferenceId = your order id." });

/** Cancelled while the buyer was on the payment page: the money is there, so a person must hear about it. */
const paidButClosed = (order: ShopOrder, payment: string | null): never => fail({ code: "paid_but_closed", status: 409, internal: true,
  message: `Order ${order.id} is ${order.status}, but ${String(payment)} was paid.`, fix: "Refund it (recipe 5) or reopen the order." });

export default {
  fetch: (request: Request, env: Env): Promise<Response> => {
    const franzpay = createFranzPay({ secretKey: env.FRANZPAY_SECRET_KEY });
    const orders = sqlStore<ShopOrder>(env.DB, { table: "shop_orders" }); // strict versions: orders are money, KV would lose one of two changes
    return franzpayWebhookHandler({
      secret: env.FRANZPAY_WEBHOOK_SECRET,
      onEvent: async (event) => {
        if (event.type !== "checkout.session.completed") return;
        const sessionId = event.data.object.id;
        const reference = (await franzpay.getCheckoutSession(sessionId)).client_reference_id ?? missing(sessionId);
        const order = (await orders.get(reference))?.doc ?? missing(reference);
        const { payment } = await confirmPayment(franzpay, sessionId, { amount: order.total, reference }); // throws: FranzPay retries
        await update(orders, reference, (current) => {
          if (current === undefined) return missing(reference);
          if (current.paymentId != null) return current; // a second delivery changes nothing
          return allowedEvents(current).includes("pay")
            ? { ...transition(current, { type: "pay" }), paymentId: payment } : paidButClosed(current, payment);
        });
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
import { fail, isKitError } from "@franzai/shopkit/errors";
import { commit, createInventory, expireReservations, release, reserve } from "@franzai/shopkit/inventory";
import type { InventoryState } from "@franzai/shopkit/inventory";
import { sqlStore, update } from "@franzai/shopkit/store";
import type { D1Like, DocStore } from "@franzai/shopkit/store";

const HOLD_MS = 15 * 60_000;
const STOCK_ID = "stock";

/** The inventory plus the orders whose pieces left the shelf: a second payment message must not take them again. */
export interface Stock {
  readonly inventory: InventoryState;
  readonly soldTo: readonly string[];
}

const needStock = (stock: Stock | undefined): Stock =>
  stock ?? fail({ code: "stock_missing", message: "No stock record yet.", fix: "Run seedStock first." });

const change = (inventory: DocStore<Stock>, edit: (state: InventoryState) => InventoryState): Promise<unknown> =>
  update(inventory, STOCK_ID, (stock) => ({ ...needStock(stock), inventory: edit(needStock(stock).inventory) }));

export const seedStock = (inventory: DocStore<Stock>): Promise<unknown> =>
  inventory.put(STOCK_ID, { inventory: createInventory({ [skuFor("tea")]: 40 }), soldTo: [] }, { expectedVersion: 0 });

/** At checkout: price from the catalog, then hold the pieces. Throws `out_of_stock` (409) when short. */
export const startCheckout = async (inventory: DocStore<Stock>, product: Product, quantity: number, orderId: string) => {
  const cart = addItem(emptyCart(), priceOf(product, skuFor(product.slug)), quantity);
  const now = Date.now();
  const expiresAt = now + HOLD_MS;
  await change(inventory, (state) => cart.lines.reduce(
    (next, line) => reserve(next, { sku: line.id, qty: line.quantity, orderId, expiresAt }, { now }).state, state));
  return { orderId, expiresAt, totals: cartTotals(cart) }; // save the order first, then create the payment session (recipe 1)
};

interface Line {
  readonly sku: string;
  readonly qty: number;
}

const take = (state: InventoryState, orderId: string, lines: readonly Line[]): InventoryState => {
  const now = Date.now();
  const held = expireReservations(state, now).state;
  if (held.reservations.some((r) => r.orderId === orderId)) return commit(held, orderId, { now }).state;
  // the buyer paid after the hold ran out: take the pieces if they are still there, else this throws `out_of_stock`
  const again = lines.reduce((next, line) => reserve(next, { ...line, orderId, expiresAt: now + HOLD_MS }, { now }).state, held);
  return commit(again, orderId, { now }).state;
};

/**
 * Paid: the pieces leave the shelf. Safe to call again for the same order. `false` = paid too late and sold out:
 * the buyer gets the money back (recipe 5) or waits for new stock, so tell a person.
 */
export const onPaid = async (inventory: DocStore<Stock>, orderId: string, lines: readonly Line[]): Promise<boolean> => {
  try {
    await update(inventory, STOCK_ID, (found) => {
      const stock = needStock(found);
      return stock.soldTo.includes(orderId) ? stock
        : { inventory: take(stock.inventory, orderId, lines), soldTo: [...stock.soldTo, orderId] };
    });
    return true;
  } catch (error) {
    if (isKitError(error) && error.code === "out_of_stock") return false;
    throw error;
  }
};

/** Cancelled by the buyer or the shop: the pieces are free again. */
export const onCancelled = (inventory: DocStore<Stock>, orderId: string): Promise<unknown> =>
  change(inventory, (state) => release(state, orderId).state);

/** Cron trigger (every few minutes): drop the holds that ran out. */
export default {
  scheduled: async (_event: unknown, env: { readonly DB: D1Like }): Promise<void> => {
    const inventory = sqlStore<Stock>(env.DB, { table: "stock" }); // strict versions: no double selling
    await change(inventory, (state) => expireReservations(state).state);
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
