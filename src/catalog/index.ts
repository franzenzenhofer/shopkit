/**
 * Products with options (size, colour), one SKU and price per variant, price lists with sale prices and validity,
 * availability windows and whole-product validation. Plain data in, plain data out.
 */
export type {
  OptionDef, PriceEntry, PriceOptions, PricedVariant, Product, Variant, VariantOverride, Window,
} from "./types.ts";
export { findVariant, isAvailable, skuFor, variantsOf } from "./variants.ts";
export { priceOf, SALE_LIST } from "./pricing.ts";
export { validateCatalog, validateProduct } from "./validate.ts";
