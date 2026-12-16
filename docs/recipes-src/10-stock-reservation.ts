import { addItem, cartTotals, emptyCart } from "../../src/cart/index.ts";
import { priceOf, skuFor } from "../../src/catalog/index.ts";
import type { Product } from "../../src/catalog/index.ts";
import { fail } from "../../src/errors/index.ts";
import { commit, createInventory, expireReservations, release, reserve } from "../../src/inventory/index.ts";
import type { InventoryState } from "../../src/inventory/index.ts";
import { sqlStore, update } from "../../src/store/index.ts";
import type { D1Like, DocStore } from "../../src/store/index.ts";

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
