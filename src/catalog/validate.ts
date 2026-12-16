import { fail } from "../errors/index.ts";
import { isCents } from "../money/index.ts";
import type { PriceEntry, Product, Window } from "./types.ts";
import { variantsOf } from "./variants.ts";

const invalid = (code: string, slug: string, message: string, fix: string): never =>
  fail({ code, message: `Product ${slug}: ${message}`, fix, details: { slug } });

const checkPrice = (slug: string, label: string, price: unknown): void => {
  if (!isCents(price, { min: 1 })) {
    invalid("catalog_invalid_price", slug, `${label} must be a positive whole number of cents, got ${String(price)}.`,
      "Use integer cents above 0 (12.50 is 1250).");
  }
};

const checkWindow = (slug: string, label: string, window: Window | undefined): void => {
  if (window?.from !== undefined && window.until !== undefined && window.from >= window.until) {
    invalid("catalog_invalid_window", slug, `${label} ends before it starts.`, "Make `until` later than `from`.");
  }
};

const checkOptions = (product: Product): void => {
  const names = new Set<string>();
  (product.options ?? []).forEach((option) => {
    if (option.name === "" || names.has(option.name)) {
      invalid("catalog_invalid_options", product.slug, `option name "${option.name}" is empty or used twice.`, "Give every option a unique name.");
    }
    names.add(option.name);
    if (option.values.length === 0 || new Set(option.values).size !== option.values.length) {
      invalid("catalog_invalid_options", product.slug, `option ${option.name} needs unique values, at least one.`,
        "List each value once, for example [\"S\", \"M\"].");
    }
  });
};

const checkEntry = (product: Product, entry: PriceEntry, skus: ReadonlySet<string>): void => {
  checkPrice(product.slug, `price in list "${entry.list}"`, entry.price);
  checkWindow(product.slug, `price in list "${entry.list}"`, entry);
  if (entry.sku !== undefined && !skus.has(entry.sku)) {
    invalid("catalog_unknown_sku", product.slug, `a price entry names the unknown SKU ${entry.sku}.`, "Use a SKU from variantsOf(product).");
  }
};

/** Returns the product when it is sound, otherwise throws a KitError (`catalog_*` code) naming what is wrong. */
export const validateProduct = (product: Product): Product => {
  const { slug } = product;
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    invalid("catalog_invalid_product", String(slug), "the slug must be lower case words joined by \"-\".", 'Use a slug such as "linen-shirt".');
  }
  if (product.name.trim() === "") invalid("catalog_invalid_product", slug, "the name is empty.", "Give the product a name.");
  if (!Number.isSafeInteger(product.rateBp) || product.rateBp < 0) {
    invalid("catalog_invalid_product", slug, "rateBp must be whole basis points.", "Use 2000 for 20 % VAT.");
  }
  checkOptions(product);
  checkWindow(slug, "the availability window", product.availability);
  const variants = variantsOf(product);
  const skus = new Set(variants.map((variant) => variant.sku));
  if (skus.size !== variants.length) {
    invalid("catalog_duplicate_sku", slug, "two variants produce the same SKU.", "Rename option values so they differ in letters or digits.");
  }
  variants.forEach((variant) => checkPrice(slug, `price of ${variant.sku}`, variant.price));
  (product.prices ?? []).forEach((entry) => checkEntry(product, entry, skus));
  return product;
};

/** Validates every product and checks that SKUs and slugs are unique across the whole catalog. */
export const validateCatalog = (products: readonly Product[]): readonly Product[] => {
  const seen = new Map<string, string>();
  products.forEach((product) => {
    validateProduct(product);
    variantsOf(product).forEach((variant) => {
      const owner = seen.get(variant.sku);
      if (owner !== undefined) {
        invalid("catalog_duplicate_sku", product.slug, `SKU ${variant.sku} is also used by ${owner}.`, "Use a different slug or option values.");
      }
      seen.set(variant.sku, product.slug);
    });
  });
  return products;
};
