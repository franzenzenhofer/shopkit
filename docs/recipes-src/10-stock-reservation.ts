import { addItem, cartTotals, emptyCart } from "../../src/cart/index.ts";
import { priceOf, skuFor } from "../../src/catalog/index.ts";
import type { Product } from "../../src/catalog/index.ts";
import { fail, isKitError } from "../../src/errors/index.ts";
import { commit, createInventory, expireReservations, release, reserve } from "../../src/inventory/index.ts";
import type { InventoryState } from "../../src/inventory/index.ts";
import { sqlStore, update } from "../../src/store/index.ts";
import type { D1Like, DocStore } from "../../src/store/index.ts";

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
