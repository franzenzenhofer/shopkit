import { describe, expect, it } from "vitest";
import { addItem, cartTotals, emptyCart } from "../src/cart/index.ts";
import {
  findVariant, isAvailable, priceOf, skuFor, validateCatalog, validateProduct, variantsOf, type Product,
} from "../src/catalog/index.ts";
import { isKitError } from "../src/errors/index.ts";
import { DAY_MS, shirt, T0 } from "./helpers/catalog-fixture.ts";

const codeOf = (run: () => unknown): string => {
  try {
    run();
  } catch (error) {
    if (isKitError(error)) return error.code;
    throw error;
  }
  return "no error";
};

describe("skuFor and variantsOf", () => {
  it("builds upper case SKUs and folds accents", () => {
    expect(skuFor("linen-shirt", ["M", "Sand"])).toBe("LINEN-SHIRT-M-SAND");
    expect(skuFor("tasse", ["Größe 2", "Café"])).toBe("TASSE-GROSSE-2-CAFE");
    expect(skuFor("candle")).toBe("CANDLE");
  });

  it("rejects an option value without letters or digits", () => {
    expect(codeOf(() => skuFor("candle", ["--"]))).toBe("catalog_invalid_sku_part");
  });

  it("creates the cartesian product, first option slowest", () => {
    const variants = variantsOf(shirt);
    expect(variants).toHaveLength(6);
    expect(variants.map((v) => v.sku).slice(0, 3)).toEqual(["LINEN-SHIRT-S-SAND", "LINEN-SHIRT-S-BLUE", "LINEN-SHIRT-M-SAND"]);
    expect(variants[1]?.options).toEqual({ size: "S", colour: "Blue" });
  });

  it("applies per-variant overrides and gives an option-free product one variant", () => {
    const variants = variantsOf(shirt);
    expect(findVariant(shirt, "LINEN-SHIRT-L-BLUE")?.price).toBe(6490);
    expect(variants.find((v) => v.sku === "LINEN-SHIRT-S-SAND")?.active).toBe(false);
    const plain: Product = { slug: "candle", name: "Beeswax Candle", price: 790, rateBp: 2000, active: true };
    expect(variantsOf(plain).map((v) => v.sku)).toEqual(["CANDLE"]);
    expect(findVariant(plain, "nope")).toBeUndefined();
  });
});

describe("priceOf", () => {
  it("returns the base price outside any sale, shaped for the cart", () => {
    const priced = priceOf(shirt, "LINEN-SHIRT-M-SAND", { now: T0 + DAY_MS });
    expect(priced).toMatchObject({ id: "LINEN-SHIRT-M-SAND", unitPrice: 5990, rateBp: 2000, source: "base" });
    expect(priced.name).toBe("Linen Shirt (M, Sand)");
  });

  it("applies the sale inside its window only (until is exclusive)", () => {
    expect(priceOf(shirt, "LINEN-SHIRT-M-SAND", { now: T0 + 2 * DAY_MS }).unitPrice).toBe(4990);
    expect(priceOf(shirt, "LINEN-SHIRT-M-SAND", { now: T0 + 5 * DAY_MS - 1 }).source).toBe("sale");
    expect(priceOf(shirt, "LINEN-SHIRT-M-SAND", { now: T0 + 5 * DAY_MS }).unitPrice).toBe(5990);
  });

  it("uses a requested price list, a variant entry beating the product-wide one", () => {
    expect(priceOf(shirt, "LINEN-SHIRT-M-BLUE", { priceList: "trade", now: T0 })).toMatchObject({ unitPrice: 3990, source: "list" });
    expect(priceOf(shirt, "LINEN-SHIRT-L-BLUE", { priceList: "trade", now: T0 }).unitPrice).toBe(4290);
    expect(priceOf(shirt, "LINEN-SHIRT-M-BLUE", { now: T0 }).unitPrice).toBe(5990);
  });

  it("never lets a sale raise a cheaper list price", () => {
    const priced = priceOf(shirt, "LINEN-SHIRT-M-BLUE", { priceList: "trade", now: T0 + 3 * DAY_MS });
    expect(priced).toMatchObject({ unitPrice: 3990, source: "list", basePrice: 5990 });
  });

  it("feeds the cart directly and unknown variants fail", () => {
    const cart = addItem(emptyCart(), priceOf(shirt, "LINEN-SHIRT-M-SAND", { now: T0 + 3 * DAY_MS }), 2);
    expect(cartTotals(cart).gross).toBe(9980);
    expect(codeOf(() => priceOf(shirt, "LINEN-SHIRT-XL-RED"))).toBe("catalog_variant_not_found");
  });
});

describe("isAvailable", () => {
  it("honours window, active flag and variant state", () => {
    expect(isAvailable(shirt, { now: T0 - 1 })).toBe(false);
    expect(isAvailable(shirt, { now: T0 })).toBe(true);
    expect(isAvailable(shirt, { now: T0 + 30 * DAY_MS })).toBe(false);
    expect(isAvailable(shirt, { now: T0, variantId: "LINEN-SHIRT-S-SAND" })).toBe(false);
    expect(isAvailable(shirt, { now: T0, variantId: "LINEN-SHIRT-S-BLUE" })).toBe(true);
    expect(isAvailable(shirt, { now: T0, variantId: "missing" })).toBe(false);
    expect(isAvailable({ ...shirt, active: false }, { now: T0 })).toBe(false);
  });
});

describe("validation", () => {
  it("accepts the fixture product", () => {
    expect(validateProduct(shirt)).toBe(shirt);
  });

  it("rejects non-positive and fractional prices", () => {
    expect(codeOf(() => validateProduct({ ...shirt, price: 0 }))).toBe("catalog_invalid_price");
    expect(codeOf(() => validateProduct({ ...shirt, price: 12.5 }))).toBe("catalog_invalid_price");
    expect(codeOf(() => validateProduct({ ...shirt, prices: [{ list: "sale", price: -1 }] }))).toBe("catalog_invalid_price");
  });

  it("finds SKUs that collide inside a product", () => {
    const clash = { ...shirt, options: [{ name: "size", values: ["M", "m"] }] };
    expect(codeOf(() => validateProduct(clash))).toBe("catalog_duplicate_sku");
  });

  it("finds SKUs that collide between products", () => {
    const twin = { ...shirt, name: "Twin" };
    expect(codeOf(() => validateCatalog([shirt, twin]))).toBe("catalog_duplicate_sku");
  });

  it("checks slug, options, windows and price-entry SKUs", () => {
    expect(codeOf(() => validateProduct({ ...shirt, slug: "Bad Slug" }))).toBe("catalog_invalid_product");
    expect(codeOf(() => validateProduct({ ...shirt, options: [{ name: "size", values: [] }] }))).toBe("catalog_invalid_options");
    expect(codeOf(() => validateProduct({ ...shirt, availability: { from: 5, until: 5 } }))).toBe("catalog_invalid_window");
    expect(codeOf(() => validateProduct({ ...shirt, prices: [{ list: "sale", price: 100, sku: "NOPE" }] }))).toBe("catalog_unknown_sku");
  });
});
