import { describe, expect, it } from "vitest";
import { isKitError, type KitError } from "../src/errors/index.ts";
import {
  adjust, available, commit, createInventory, emptyInventory, expireReservations, release, reserve, restock,
} from "../src/inventory/index.ts";

const NOW = Date.UTC(2026, 11, 1, 10, 0, 0);
const MIN = 60_000;

const errorOf = (run: () => unknown): KitError => {
  try {
    run();
  } catch (error) {
    if (isKitError(error)) return error;
    throw error;
  }
  throw new Error("expected a KitError");
};

const start = () => createInventory({ "TEE-M": 5, "MUG": 2 });

describe("reserve", () => {
  it("holds pieces and reports an event, leaving the input state untouched", () => {
    const before = start();
    const { state, events } = reserve(before, { sku: "TEE-M", qty: 3, orderId: "o1", expiresAt: NOW + 15 * MIN }, { now: NOW });
    expect(available(state, "TEE-M", NOW)).toBe(2);
    expect(available(before, "TEE-M", NOW)).toBe(5);
    expect(events).toEqual([{ type: "reserved", sku: "TEE-M", qty: 3, orderId: "o1", at: NOW }]);
  });

  it("fails with out_of_stock and the available count", () => {
    const { state } = reserve(start(), { sku: "MUG", qty: 2, orderId: "o1", expiresAt: NOW + MIN }, { now: NOW });
    const error = errorOf(() => reserve(state, { sku: "MUG", qty: 1, orderId: "o2", expiresAt: NOW + MIN }, { now: NOW }));
    expect(error.code).toBe("out_of_stock");
    expect(error.details).toMatchObject({ sku: "MUG", requested: 1, available: 0 });
  });

  it("frees pieces of an expired hold for the next buyer and reports the expiry", () => {
    const first = reserve(start(), { sku: "MUG", qty: 2, orderId: "o1", expiresAt: NOW + MIN }, { now: NOW }).state;
    const later = NOW + 2 * MIN;
    expect(available(first, "MUG", later)).toBe(2);
    const second = reserve(first, { sku: "MUG", qty: 2, orderId: "o2", expiresAt: later + MIN }, { now: later });
    expect(second.events.map((e) => e.type)).toEqual(["expired", "reserved"]);
    expect(second.state.reservations).toHaveLength(1);
  });

  it("rejects bad input", () => {
    const run = (qty: number, orderId = "o1", expiresAt = NOW + MIN) =>
      () => reserve(start(), { sku: "MUG", qty, orderId, expiresAt }, { now: NOW });
    expect(errorOf(run(0)).code).toBe("inventory_invalid_quantity");
    expect(errorOf(run(1.5)).code).toBe("inventory_invalid_quantity");
    expect(errorOf(run(1, "o1", NOW)).code).toBe("inventory_invalid_expiry");
    expect(errorOf(() => reserve(start(), { sku: "NOPE", qty: 1, orderId: "o", expiresAt: NOW + MIN }, { now: NOW })).code)
      .toBe("inventory_unknown_sku");
  });

  it("refuses the same SKU twice for one order but allows two SKUs", () => {
    const one = reserve(start(), { sku: "MUG", qty: 1, orderId: "o1", expiresAt: NOW + MIN }, { now: NOW }).state;
    expect(errorOf(() => reserve(one, { sku: "MUG", qty: 1, orderId: "o1", expiresAt: NOW + MIN }, { now: NOW })).code)
      .toBe("inventory_duplicate_reservation");
    expect(reserve(one, { sku: "TEE-M", qty: 1, orderId: "o1", expiresAt: NOW + MIN }, { now: NOW }).state.reservations).toHaveLength(2);
  });
});

describe("commit and release", () => {
  const held = reserve(
    reserve(start(), { sku: "TEE-M", qty: 2, orderId: "o1", expiresAt: NOW + 15 * MIN }, { now: NOW }).state,
    { sku: "MUG", qty: 1, orderId: "o1", expiresAt: NOW + 15 * MIN }, { now: NOW }).state;

  it("commit takes the pieces off the shelf for good", () => {
    const { state, events } = commit(held, "o1", { now: NOW + MIN });
    expect(state.stock).toEqual({ "TEE-M": 3, MUG: 1 });
    expect(state.reservations).toHaveLength(0);
    expect(events.map((e) => e.type)).toEqual(["committed", "committed"]);
    expect(available(state, "TEE-M", NOW + 20 * MIN)).toBe(3);
  });

  it("commit refuses an expired hold and an unknown order", () => {
    expect(errorOf(() => commit(held, "o1", { now: NOW + 16 * MIN })).code).toBe("inventory_reservation_expired");
    expect(errorOf(() => commit(held, "zzz", { now: NOW })).code).toBe("inventory_no_reservation");
  });

  it("release frees the pieces and keeps the stock", () => {
    const { state, events } = release(held, "o1", { now: NOW + MIN });
    expect(state.stock).toEqual({ "TEE-M": 5, MUG: 2 });
    expect(available(state, "TEE-M", NOW + MIN)).toBe(5);
    expect(events.map((e) => e.type)).toEqual(["released", "released"]);
    expect(errorOf(() => release(state, "o1")).code).toBe("inventory_no_reservation");
  });
});

describe("expireReservations", () => {
  it("removes only the ended holds", () => {
    const a = reserve(start(), { sku: "TEE-M", qty: 1, orderId: "a", expiresAt: NOW + MIN }, { now: NOW }).state;
    const b = reserve(a, { sku: "TEE-M", qty: 1, orderId: "b", expiresAt: NOW + 10 * MIN }, { now: NOW }).state;
    const { state, events } = expireReservations(b, NOW + 5 * MIN);
    expect(state.reservations.map((r) => r.orderId)).toEqual(["b"]);
    expect(events).toEqual([{ type: "expired", sku: "TEE-M", qty: 1, orderId: "a", at: NOW + 5 * MIN }]);
  });
});

describe("restock and adjust", () => {
  it("restock adds pieces, creates new SKUs and needs a reason", () => {
    const { state, events } = restock(emptyInventory(), { sku: "NEW", qty: 4, reason: "delivery" }, { now: NOW });
    expect(state.stock).toEqual({ NEW: 4 });
    expect(events[0]).toMatchObject({ type: "restocked", reason: "delivery", qty: 4 });
    expect(errorOf(() => restock(state, { sku: "NEW", qty: 1, reason: " " })).code).toBe("inventory_reason_required");
    expect(errorOf(() => restock(state, { sku: "NEW", qty: -1, reason: "x" })).code).toBe("inventory_invalid_quantity");
  });

  it("adjust corrects up and down but never below zero or below reserved", () => {
    const held = reserve(start(), { sku: "TEE-M", qty: 4, orderId: "o1", expiresAt: NOW + MIN }, { now: NOW }).state;
    expect(adjust(held, { sku: "TEE-M", qty: -1, reason: "damaged" }, { now: NOW }).state.stock["TEE-M"]).toBe(4);
    const error = errorOf(() => adjust(held, { sku: "TEE-M", qty: -2, reason: "count" }, { now: NOW }));
    expect(error.code).toBe("out_of_stock");
    expect(error.details).toMatchObject({ available: 1 });
    expect(errorOf(() => adjust(start(), { sku: "MUG", qty: 0, reason: "x" })).code).toBe("inventory_invalid_quantity");
    expect(errorOf(() => adjust(start(), { sku: "GHOST", qty: 1, reason: "x" })).code).toBe("inventory_unknown_sku");
  });

  it("createInventory rejects negative stock", () => {
    expect(errorOf(() => createInventory({ A: -1 })).code).toBe("inventory_invalid_quantity");
  });
});
