import { fail } from "../errors/index.ts";
import type { Product, Variant, Window } from "./types.ts";

const cleanPart = (text: string): string =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-+|-+$/g, "");

/** "tee", ["M", "Red"] -> "TEE-M-RED". Upper case, letters and digits only, parts joined by "-". */
export const skuFor = (productSlug: string, optionValues: readonly string[] = []): string => {
  const parts = [productSlug, ...optionValues].map(cleanPart);
  if (parts.some((part) => part === "")) {
    return fail({ code: "catalog_invalid_sku_part", message: `Cannot build a SKU from "${productSlug}" and [${optionValues.join(", ")}].`,
      fix: "Use a slug and option values that contain at least one letter or digit.", details: { productSlug } });
  }
  return parts.join("-");
};

const combine = (lists: readonly (readonly string[])[]): readonly (readonly string[])[] =>
  lists.reduce<readonly (readonly string[])[]>(
    (rows, values) => rows.flatMap((row) => values.map((value) => [...row, value])), [[]]);

/**
 * Every combination of the product options (the first option changes slowest). A product without options has one
 * variant. The variant id is its SKU. Prices and `active` come from `variantOverrides`, else from the product.
 */
export const variantsOf = (product: Product): readonly Variant[] => {
  const options = product.options ?? [];
  return combine(options.map((option) => option.values)).map((values): Variant => {
    const sku = skuFor(product.slug, values);
    const override = product.variantOverrides?.[sku];
    return {
      id: sku,
      sku,
      options: Object.fromEntries(options.map((option, index) => [option.name, values[index] ?? ""])),
      price: override?.price ?? product.price,
      active: override?.active ?? true,
    };
  });
};

/** The variant with this id (its SKU), or undefined. */
export const findVariant = (product: Product, variantId: string): Variant | undefined =>
  variantsOf(product).find((variant) => variant.id === variantId);

export const inWindow = (window: Window | undefined, now: number): boolean =>
  window === undefined || ((window.from === undefined || now >= window.from) && (window.until === undefined || now < window.until));

/**
 * Can this be bought at `now`? The product must be active and inside its availability window; with a `variantId`
 * the variant must exist and be active too. Never throws: an unknown variant is simply not available.
 */
export const isAvailable = (product: Product, options: { readonly now?: number; readonly variantId?: string } = {}): boolean => {
  const now = options.now ?? Date.now();
  if (!product.active || !inWindow(product.availability, now)) return false;
  if (options.variantId === undefined) return true;
  return findVariant(product, options.variantId)?.active === true;
};
