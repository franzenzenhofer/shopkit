import { describe, expect, it } from "vitest";
import { addItem, cartTotals, emptyCart } from "../src/cart/index.ts";
import { isKitError } from "../src/errors/index.ts";
import {
  applyPromotion, normalizeCode, refusalMessage, validatePromotion, type Promotion,
} from "../src/promotions/index.ts";

const NOW = 1_800_000_000_000;
const base: Promotion = { code: "SAVE10", kind: "percent", value: 10 };

const cart = addItem(addItem(emptyCart(), { id: "tee", name: "Tee", unitPrice: 2499, rateBp: 2000 }, 2),
  { id: "book", name: "Book", unitPrice: 1590, rateBp: 1000 });
const totals = cartTotals(cart);

const reasonOf = (promotion: Promotion, usage = {}): string => {
  const result = applyPromotion(totals, promotion, { now: NOW, usage });
  return result.ok ? "ok" : result.reason;
};

describe("bad definitions", () => {
  it("percent with 3 decimals is promo_bad_definition, a NaN clock is refused", () => {
    const code = (run: () => unknown): string => {
      try { run(); } catch (error) { return isKitError(error) ? error.code : "other"; }
      return "none";
    };
    expect(code(() => applyPromotion(totals, { ...base, value: 10.005 }, { now: NOW }))).toBe("promo_bad_definition");
    expect(code(() => applyPromotion(totals, { ...base, validTo: NOW - 1 }, { now: Number.NaN }))).toBe("promo_bad_time");
  });
  it("lines with a repeated id are discounted by their own share", () => {
    const twin = { lines: [{ id: "a", gross: 1000, rateBp: 2000 }, { id: "a", gross: 3000, rateBp: 2000 }] };
    const result = applyPromotion(twin, { ...base, value: 10 }, { now: NOW });
    expect(result.ok && result.discount).toBe(400);
    expect(result.ok && result.lines.map((line) => line.discount)).toEqual([100, 300]);
  });
});

describe("normalizeCode", () => {
  it("trims and upper-cases", () => {
    expect(normalizeCode("  save10 ")).toBe("SAVE10");
    expect(normalizeCode("Save-10")).toBe("SAVE-10");
  });

  it("refusalMessage is a sentence per reason", () => {
    expect(refusalMessage("expired")).toBe("This promo code has expired.");
  });
});

describe("validatePromotion", () => {
  it("accepts a plain promotion", () => {
    expect(validatePromotion(base, 5000, { now: NOW })).toEqual({ ok: true });
  });

  it("checks active, window and bounds inclusively", () => {
    expect(reasonOf({ ...base, active: false })).toBe("inactive");
    expect(reasonOf({ ...base, validFrom: NOW + 1 })).toBe("not_started");
    expect(reasonOf({ ...base, validFrom: NOW })).toBe("ok");
    expect(reasonOf({ ...base, validTo: NOW - 1 })).toBe("expired");
    expect(reasonOf({ ...base, validTo: NOW })).toBe("ok");
    expect(reasonOf({ ...base, validFrom: null, validTo: null })).toBe("ok");
  });

  it("checks the minimum order against the whole cart gross", () => {
    expect(totals.gross).toBe(6588);
    expect(reasonOf({ ...base, minOrder: 6589 })).toBe("min_order");
    expect(reasonOf({ ...base, minOrder: 6588 })).toBe("ok");
  });

  it("checks max uses and per-customer limit from numbers passed in", () => {
    const limited = { ...base, maxUses: 100, perCustomerLimit: 1 };
    expect(reasonOf(limited, { totalUses: 99, customerUses: 0 })).toBe("ok");
    expect(reasonOf(limited, { totalUses: 100, customerUses: 0 })).toBe("max_uses");
    expect(reasonOf(limited, { totalUses: 5, customerUses: 1 })).toBe("customer_limit");
    expect(reasonOf({ ...base, maxUses: 0 }, { totalUses: 0 })).toBe("max_uses");
  });

  it("refusals carry a message", () => {
    const result = validatePromotion({ ...base, active: false }, 100, { now: NOW });
    expect(result).toEqual({ ok: false, reason: "inactive", message: "This promo code is not active." });
  });

  it("throws promo_bad_definition for nonsense promotions", () => {
    for (const bad of [{ ...base, value: 101 }, { ...base, value: -1 }, { ...base, kind: "fixed" as const, value: 1.5 }]) {
      try {
        validatePromotion(bad, 100, { now: NOW });
        throw new Error("expected a throw");
      } catch (error) {
        expect(isKitError(error) && error.code).toBe("promo_bad_definition");
      }
    }
  });
});

describe("applyPromotion", () => {
  it("percent: takes percent of the gross, spread per line, sums exactly", () => {
    const result = applyPromotion(totals, base, { now: NOW });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.discount).toBe(659);
    expect(result.lines.map((line) => line.discount)).toEqual([500, 159]);
    expect(result.gross).toBe(6588 - 659);
    expect(result.net + result.vat).toBe(result.gross);
    expect(result.lines[0]).toMatchObject({ id: "tee", gross: 4498, rateBp: 2000 });
  });

  it("fixed: takes the amount and never goes below 0", () => {
    const small = { lines: [{ id: "a", gross: 300, rateBp: 2000 }, { id: "b", gross: 200, rateBp: 0 }] };
    const result = applyPromotion(small, { code: "BIG", kind: "fixed", value: 10_000 }, { now: NOW });
    expect(result).toMatchObject({ ok: true, discount: 500, gross: 0, net: 0, vat: 0 });
    if (result.ok) expect(result.lines.every((line) => line.gross >= 0)).toBe(true);
  });

  it("fixed amounts are allocated exactly over odd line sizes", () => {
    const odd = { lines: [{ id: "a", gross: 333, rateBp: 2000 }, { id: "b", gross: 334, rateBp: 2000 },
      { id: "c", gross: 1, rateBp: 2000 }] };
    for (let value = 0; value <= 668; value += 1) {
      const result = applyPromotion(odd, { code: "F", kind: "fixed", value }, { now: NOW });
      if (!result.ok) throw new Error(result.reason);
      expect(result.discount).toBe(value);
      result.lines.forEach((line, index) => expect(line.discount).toBeLessThanOrEqual(odd.lines[index]?.gross ?? 0));
    }
  });

  it("100 percent empties the cart", () => {
    const result = applyPromotion(totals, { ...base, value: 100 }, { now: NOW });
    expect(result).toMatchObject({ ok: true, discount: 6588, gross: 0 });
  });

  it("restricts to chosen lines", () => {
    const result = applyPromotion(totals, { ...base, lineIds: ["book"] }, { now: NOW });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.lines.map((line) => line.discount)).toEqual([0, 159]);
    expect(reasonOf({ ...base, lineIds: ["nothing"] })).toBe("no_eligible_items");
  });

  it("an empty cart has no eligible items", () => {
    const result = applyPromotion(cartTotals(emptyCart()), base, { now: NOW });
    expect(result).toMatchObject({ ok: false, reason: "no_eligible_items" });
  });

  it("does not change its input", () => {
    const before = JSON.stringify(totals);
    applyPromotion(totals, base, { now: NOW });
    expect(JSON.stringify(totals)).toBe(before);
  });
});
