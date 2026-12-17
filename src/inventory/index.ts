/**
 * Stock per SKU with time-limited reservations. State in, `{ state, events }` out. Stock never goes below zero and
 * reserved pieces cannot be sold twice. Keep the state wherever you like and run one change at a time per state.
 */
import { fail } from "../errors/index.ts";
import { assertMillis } from "../time/index.ts";
import type {
  ClockOptions, InventoryChange, InventoryEvent, InventoryState, Reservation, ReserveInput, StockInput,
} from "./types.ts";

export type * from "./types.ts";

export const emptyInventory = (): InventoryState => ({ stock: {}, reservations: [] });

/** Starts a state from `{ sku: pieces }`. */
export const createInventory = (stock: Readonly<Record<string, number>>): InventoryState => {
  Object.entries(stock).forEach(([sku, qty]) => {
    if (!Number.isSafeInteger(qty) || qty < 0) {
      fail({ code: "inventory_invalid_quantity", message: `Stock of ${sku} must be a whole number of 0 or more, got ${String(qty)}.`,
        fix: "Pass whole pieces.", details: { sku } });
    }
  });
  return { stock: { ...stock }, reservations: [] };
};

const checkQty = (qty: unknown, label: string): void => {
  if (typeof qty !== "number" || !Number.isSafeInteger(qty) || qty < 1) {
    fail({ code: "inventory_invalid_quantity", message: `${label} must be a whole number of at least 1, got ${String(qty)}.`,
      fix: "Pass a positive integer." });
  }
};

const clockOf = (options: ClockOptions): number => assertMillis(options.now ?? Date.now(), "now", "inventory_invalid_time");

/** Only SKUs you created count: names every object has, such as "constructor", are unknown. */
const onShelf = (state: InventoryState, sku: string): number | undefined =>
  Object.hasOwn(state.stock, sku) ? state.stock[sku] : undefined;

const known = (state: InventoryState, sku: string): number => {
  const onHand = onShelf(state, sku);
  if (onHand === undefined) {
    return fail({ code: "inventory_unknown_sku", message: `No stock record for ${sku}.`,
      fix: "Add it with restock or createInventory first.", status: 404, details: { sku } });
  }
  return onHand;
};

const isActive = (reservation: Reservation, now: number): boolean => reservation.expiresAt > now;

const reservedOf = (state: InventoryState, sku: string, now: number): number =>
  state.reservations.filter((r) => r.sku === sku && isActive(r, now)).reduce((sum, r) => sum + r.qty, 0);

/** Pieces that can still be reserved: on the shelf minus active reservations. Throws for an unknown SKU. */
export const available = (state: InventoryState, sku: string, now: number = Date.now()): number =>
  known(state, sku) - reservedOf(state, sku, clockOf({ now }));

const outOfStock = (sku: string, wanted: number, left: number): never => fail({ code: "out_of_stock",
  message: `Only ${left} of ${sku} available, ${wanted} wanted.`,
  fix: left > 0 ? `Ask for ${left} or fewer.` : "Offer a restock notice or another variant.", status: 409,
  details: { sku, requested: wanted, available: left } });

const event = (type: InventoryEvent["type"], r: Reservation, at: number): InventoryEvent =>
  ({ type, sku: r.sku, qty: r.qty, orderId: r.orderId, at }) as InventoryEvent;

/** Drops reservations that ran out before `now` (they hold no stock anyway) and reports them as `expired`. */
export const expireReservations = (state: InventoryState, now: number = Date.now()): InventoryChange => {
  clockOf({ now });
  const gone = state.reservations.filter((r) => !isActive(r, now));
  return { state: { ...state, reservations: state.reservations.filter((r) => isActive(r, now)) },
    events: gone.map((r) => event("expired", r, now)) };
};

/** Holds `qty` pieces for an order until `expiresAt`. Throws `out_of_stock` (with `details.available`) when short. */
export const reserve = (state: InventoryState, input: ReserveInput, options: ClockOptions = {}): InventoryChange => {
  const now = clockOf(options);
  checkQty(input.qty, "qty");
  if (!Number.isFinite(input.expiresAt) || input.expiresAt <= now) {
    fail({ code: "inventory_invalid_expiry", message: "expiresAt must be in the future.", fix: "Pass now plus the hold time, e.g. +15 minutes." });
  }
  const swept = expireReservations(state, now);
  if (swept.state.reservations.some((r) => r.orderId === input.orderId && r.sku === input.sku)) {
    fail({ code: "inventory_duplicate_reservation", message: `Order ${input.orderId} already holds ${input.sku}.`,
      fix: "Release the order first, or reserve each SKU once per order.", status: 409 });
  }
  const left = available(swept.state, input.sku, now);
  if (input.qty > left) return outOfStock(input.sku, input.qty, left);
  // one end time per order: otherwise a part could run out first and only the rest would be sold
  const expiresAt = swept.state.reservations.find((r) => r.orderId === input.orderId)?.expiresAt ?? input.expiresAt;
  return { state: { ...swept.state, reservations: [...swept.state.reservations, { ...input, expiresAt }] },
    events: [...swept.events, event("reserved", input, now)] };
};

const takeOrder = (state: InventoryState, orderId: string): readonly Reservation[] => {
  const mine = state.reservations.filter((r) => r.orderId === orderId);
  if (mine.length === 0) {
    fail({ code: "inventory_no_reservation", message: `Order ${orderId} holds no reservation.`,
      fix: "It may have expired, been released or committed already. Reserve again if the order is still wanted.",
      status: 404, details: { orderId } });
  }
  return mine;
};

const without = (state: InventoryState, orderId: string): readonly Reservation[] =>
  state.reservations.filter((r) => r.orderId !== orderId);

/** The order is paid: its reserved pieces leave the shelf. Throws when nothing is reserved or the hold already ran out. */
export const commit = (state: InventoryState, orderId: string, options: ClockOptions = {}): InventoryChange => {
  const now = clockOf(options);
  const mine = takeOrder(state, orderId);
  if (mine.some((r) => !isActive(r, now))) {
    fail({ code: "inventory_reservation_expired", message: `The reservation of order ${orderId} ran out.`,
      fix: "Reserve again (it fails with out_of_stock if the pieces are gone), then commit.", status: 409, details: { orderId } });
  }
  const stock = mine.reduce((acc, r) => ({ ...acc, [r.sku]: (acc[r.sku] ?? 0) - r.qty }), { ...state.stock });
  return { state: { stock, reservations: without(state, orderId) }, events: mine.map((r) => event("committed", r, now)) };
};

/** The order is cancelled: its reserved pieces are free again. */
export const release = (state: InventoryState, orderId: string, options: ClockOptions = {}): InventoryChange => {
  const now = clockOf(options);
  const mine = takeOrder(state, orderId);
  return { state: { ...state, reservations: without(state, orderId) }, events: mine.map((r) => event("released", r, now)) };
};

const checkReason = (reason: string): void => {
  if (typeof reason !== "string" || reason.trim() === "") {
    fail({ code: "inventory_reason_required", message: "A stock change needs a reason.", fix: 'Pass for example "delivery 2026-12" or "count".' });
  }
};

/** New pieces arrive. Creates the SKU when it is new. */
export const restock = (state: InventoryState, input: StockInput, options: ClockOptions = {}): InventoryChange => {
  checkQty(input.qty, "qty");
  checkReason(input.reason);
  const at = clockOf(options);
  const stock = { ...state.stock, [input.sku]: (onShelf(state, input.sku) ?? 0) + input.qty };
  return { state: { ...state, stock }, events: [{ type: "restocked", sku: input.sku, qty: input.qty, reason: input.reason, at }] };
};

/** A signed correction (count, damage, loss). Refused when it would drop below zero or below what is reserved. */
export const adjust = (state: InventoryState, input: StockInput, options: ClockOptions = {}): InventoryChange => {
  if (!Number.isSafeInteger(input.qty) || input.qty === 0) {
    fail({ code: "inventory_invalid_quantity", message: `An adjustment must be a whole number other than 0, got ${String(input.qty)}.`,
      fix: "Use a signed integer such as -2." });
  }
  checkReason(input.reason);
  const at = clockOf(options);
  const left = available(state, input.sku, at);
  if (left + input.qty < 0) return outOfStock(input.sku, -input.qty, left);
  const stock = { ...state.stock, [input.sku]: known(state, input.sku) + input.qty };
  return { state: { ...state, stock }, events: [{ type: "adjusted", sku: input.sku, qty: input.qty, reason: input.reason, at }] };
};
