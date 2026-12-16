import { fail } from "../errors/index.ts";
import type { Cents } from "../money/index.ts";
import type { PriceEntry, PriceOptions, PricedVariant, Product, Variant } from "./types.ts";
import { findVariant, inWindow } from "./variants.ts";

export const SALE_LIST = "sale";

const validEntries = (product: Product, variant: Variant, list: string, now: number): readonly PriceEntry[] =>
  (product.prices ?? []).filter((entry) => entry.list === list && (entry.sku === undefined || entry.sku === variant.sku)
    && inWindow(entry, now));

/** An entry for exactly this variant beats a product-wide entry; among equals the lowest price wins. */
const pickEntry = (entries: readonly PriceEntry[]): PriceEntry | undefined => {
  const specific = entries.filter((entry) => entry.sku !== undefined);
  const pool = specific.length > 0 ? specific : entries;
  return pool.reduce<PriceEntry | undefined>((best, entry) => (best === undefined || entry.price < best.price ? entry : best), undefined);
};

const variantName = (product: Product, variant: Variant): string => {
  const chosen = Object.values(variant.options);
  return chosen.length === 0 ? product.name : `${product.name} (${chosen.join(", ")})`;
};

/**
 * The price to charge now, shaped for the cart (`addItem(cart, priceOf(...))`). Order: the variant price, replaced by
 * the requested price list when it has a valid entry, then lowered by a valid "sale" entry when that is cheaper.
 * Throws `catalog_variant_not_found` for an unknown variant.
 */
export const priceOf = (product: Product, variantId: string, options: PriceOptions = {}): PricedVariant => {
  const variant = findVariant(product, variantId);
  if (variant === undefined) {
    return fail({ code: "catalog_variant_not_found", message: `Product ${product.slug} has no variant ${variantId}.`,
      fix: "Pick an id from variantsOf(product).", status: 404, details: { slug: product.slug, variantId } });
  }
  const now = options.now ?? Date.now();
  const listed = options.priceList === undefined ? undefined : pickEntry(validEntries(product, variant, options.priceList, now));
  const sale = pickEntry(validEntries(product, variant, SALE_LIST, now));
  const afterList: Cents = listed?.price ?? variant.price;
  const saleWins = sale !== undefined && sale.price < afterList;
  const unitPrice = saleWins ? sale.price : afterList;
  const source = saleWins ? "sale" : listed === undefined ? "base" : "list";
  return { id: variant.id, sku: variant.sku, name: variantName(product, variant), unitPrice, rateBp: product.rateBp,
    basePrice: variant.price, source };
};
