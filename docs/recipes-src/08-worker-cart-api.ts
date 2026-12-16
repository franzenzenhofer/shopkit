import { addItem, cartTotals, emptyCart } from "../../src/cart/index.ts";
import type { Cart, CartTotals } from "../../src/cart/index.ts";
import { priceOf, skuFor } from "../../src/catalog/index.ts";
import type { Product } from "../../src/catalog/index.ts";
import { newId } from "../../src/codes/index.ts";
import { fail } from "../../src/errors/index.ts";
import { errorResponse, json, readJson } from "../../src/http/index.ts";
import type { OrderState } from "../../src/orders/index.ts";
import { kvStore, sqlStore, update } from "../../src/store/index.ts";
import type { D1Like, DocStore, KvNamespaceLike } from "../../src/store/index.ts";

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
