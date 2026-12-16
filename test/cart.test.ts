import { describe, expect, it } from "vitest";
import { isKitError } from "../src/errors/index.ts";
import {
  addItem, cartTotals, emptyCart, removeItem, setQuantity, validateCart, type CartItemInput,
} from "../src/cart/index.ts";

const codeOf = (run: () => unknown): string => {
  try {
    run();
  } catch (error) {
    if (isKitError(error)) return error.code;
    throw error;
  }
  return "no error";
};

const tee: CartItemInput = { id: "tee", name: "T-Shirt", unitPrice: 2499, rateBp: 2000 };
const book: CartItemInput = { id: "book", name: "Book", unitPrice: 1590, rateBp: 1000 };

describe("cart changes", () => {
  it("starts empty and never mutates", () => {
    const empty = emptyCart();
    const one = addItem(empty, tee);
    expect(empty.lines).toHaveLength(0);
    expect(one.lines).toEqual([{ ...tee, quantity: 1 }]);
    expect(Object.isFrozen(empty)).toBe(false);
  });

  it("adding the same item again increases the quantity", () => {
    const cart = addItem(addItem(emptyCart(), tee, 2), tee, 3);
    expect(cart.lines).toHaveLength(1);
    expect(cart.lines[0]?.quantity).toBe(5);
  });

  it("setQuantity changes, 0 removes", () => {
    const cart = addItem(addItem(emptyCart(), tee), book);
    expect(setQuantity(cart, "tee", 4).lines[0]?.quantity).toBe(4);
    expect(setQuantity(cart, "tee", 0).lines.map((line) => line.id)).toEqual(["book"]);
    expect(cart.lines[0]?.quantity).toBe(1);
  });

  it("removeItem removes a line", () => {
    const cart = addItem(addItem(emptyCart(), tee), book);
    expect(removeItem(cart, "tee").lines.map((line) => line.id)).toEqual(["book"]);
  });

  it("keeps the order of lines when a quantity changes", () => {
    const cart = addItem(addItem(emptyCart(), tee), book);
    expect(addItem(cart, tee).lines.map((line) => line.id)).toEqual(["tee", "book"]);
  });
});

describe("cart errors", () => {
  it("rejects bad quantities", () => {
    expect(codeOf(() => addItem(emptyCart(), tee, 0))).toBe("cart_invalid_quantity");
    expect(codeOf(() => addItem(emptyCart(), tee, 1.5))).toBe("cart_invalid_quantity");
    expect(codeOf(() => addItem(emptyCart(), tee, -1))).toBe("cart_invalid_quantity");
    expect(codeOf(() => setQuantity(addItem(emptyCart(), tee), "tee", -2))).toBe("cart_invalid_quantity");
  });

  it("enforces maxQuantity on add and set", () => {
    const options = { maxQuantity: 20 };
    const full = addItem(emptyCart(), tee, 20, options);
    expect(codeOf(() => addItem(full, tee, 1, options))).toBe("cart_quantity_limit");
    expect(codeOf(() => setQuantity(full, "tee", 21, options))).toBe("cart_quantity_limit");
    expect(setQuantity(full, "tee", 20, options).lines[0]?.quantity).toBe(20);
  });

  it("enforces maxLines", () => {
    const cart = addItem(emptyCart(), tee, 1, { maxLines: 1 });
    expect(codeOf(() => addItem(cart, book, 1, { maxLines: 1 }))).toBe("cart_too_many_lines");
    expect(addItem(cart, tee, 1, { maxLines: 1 }).lines).toHaveLength(1);
  });

  it("rejects missing lines, bad items and changed prices", () => {
    expect(codeOf(() => setQuantity(emptyCart(), "tee", 1))).toBe("cart_line_missing");
    expect(codeOf(() => removeItem(emptyCart(), "tee"))).toBe("cart_line_missing");
    expect(codeOf(() => addItem(emptyCart(), { ...tee, id: "" }))).toBe("cart_invalid_item");
    expect(codeOf(() => addItem(emptyCart(), { ...tee, unitPrice: 9.99 }))).toBe("money_not_cents");
    expect(codeOf(() => addItem(emptyCart(), { ...tee, rateBp: -1 }))).toBe("cart_invalid_item");
    const cart = addItem(emptyCart(), tee);
    expect(codeOf(() => addItem(cart, { ...tee, unitPrice: 1 }))).toBe("cart_price_changed");
  });

  it("validateCart checks a cart that came from outside", () => {
    const good = addItem(emptyCart(), tee, 2);
    expect(validateCart(good, { maxQuantity: 5 })).toBe(good);
    expect(codeOf(() => validateCart({ lines: [{ ...tee, quantity: 99 }] }, { maxQuantity: 5 }))).toBe("cart_quantity_limit");
    expect(codeOf(() => validateCart({ lines: [{ ...tee, quantity: 1 }, { ...tee, quantity: 1 }] }))).toBe("cart_duplicate_line");
    expect(codeOf(() => validateCart({ lines: [{ ...tee, quantity: 0 }] }))).toBe("cart_invalid_quantity");
  });
});

describe("cartTotals", () => {
  it("an empty cart has zero totals", () => {
    expect(cartTotals(emptyCart())).toEqual({ lines: [], count: 0, byRate: [], gross: 0, net: 0, vat: 0 });
  });

  it("splits VAT per line at the line rate and sums", () => {
    const cart = addItem(addItem(emptyCart(), tee, 3), book, 2);
    const totals = cartTotals(cart);
    expect(totals.count).toBe(5);
    expect(totals.lines[0]).toMatchObject({ id: "tee", gross: 7497, net: 6248, vat: 1249, rateBp: 2000 });
    expect(totals.lines[1]).toMatchObject({ id: "book", gross: 3180, net: 2891, vat: 289, rateBp: 1000 });
    expect(totals.gross).toBe(7497 + 3180);
    expect(totals.net + totals.vat).toBe(totals.gross);
    expect(totals.byRate.map((rate) => rate.rateBp)).toEqual([1000, 2000]);
  });

  it("addItem rejects a negative or zero quantity even when the line exists", () => {
    const cart = addItem(emptyCart(), tee, 3);
    expect(codeOf(() => addItem(cart, tee, -1))).toBe("cart_invalid_quantity");
    expect(codeOf(() => addItem(cart, tee, 0))).toBe("cart_invalid_quantity");
  });

  it("taxRateOf wins over line rateBp; no rate means 0", () => {
    const cart = addItem(emptyCart(), { id: "x", name: "X", unitPrice: 1200 });
    expect(cartTotals(cart).vat).toBe(0);
    expect(cartTotals(cart, { taxRateOf: () => 2000 })).toMatchObject({ net: 1000, vat: 200 });
    const taxed = addItem(emptyCart(), tee);
    expect(cartTotals(taxed, { taxRateOf: () => 0 }).vat).toBe(0);
  });
});
