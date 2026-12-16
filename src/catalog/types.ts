import type { Cents } from "../money/index.ts";

/** One option axis of a product, for example `{ name: "size", values: ["S", "M", "L"] }`. */
export interface OptionDef {
  readonly name: string;
  readonly values: readonly string[];
}

/** A time window in epoch milliseconds. `from` is inclusive, `until` is exclusive. Both are optional. */
export interface Window {
  readonly from?: number;
  readonly until?: number;
}

/**
 * A price that replaces the variant price while it is valid. The list named "sale" applies to everybody; any other
 * list (for example "trade") applies only when `priceOf` is asked for it. `sku` limits it to one variant.
 */
export interface PriceEntry extends Window {
  readonly list: string;
  readonly price: Cents;
  readonly sku?: string;
}

/** Per-variant changes to the product defaults. */
export interface VariantOverride {
  readonly price?: Cents;
  readonly active?: boolean;
}

export interface Product {
  readonly slug: string;
  readonly name: string;
  /** Default gross price in cents of every variant. */
  readonly price: Cents;
  /** VAT rate in basis points, 2000 = 20 %. */
  readonly rateBp: number;
  readonly options?: readonly OptionDef[];
  /** Overrides by SKU, for a variant with its own price or one that is switched off. */
  readonly variantOverrides?: Readonly<Record<string, VariantOverride>>;
  readonly prices?: readonly PriceEntry[];
  /** When the product may be sold. */
  readonly availability?: Window;
  /** Master switch. false = never sellable. */
  readonly active: boolean;
}

export interface Variant {
  /** Same as `sku`: the id to pass to `priceOf` and to the cart. */
  readonly id: string;
  readonly sku: string;
  /** Option name to chosen value, for example `{ size: "M", colour: "Red" }`. */
  readonly options: Readonly<Record<string, string>>;
  /** The price before price lists and sales. */
  readonly price: Cents;
  readonly active: boolean;
}

export interface PriceOptions {
  /** A price list name such as "trade". Sale prices apply without it. */
  readonly priceList?: string;
  /** Epoch milliseconds. Default Date.now(). */
  readonly now?: number;
}

/** Fits the cart's `CartItemInput`: pass it straight to `addItem`. The extra fields explain the price. */
export interface PricedVariant {
  readonly id: string;
  readonly name: string;
  readonly unitPrice: Cents;
  readonly rateBp: number;
  /** The price without any list or sale. */
  readonly basePrice: Cents;
  /** Where `unitPrice` came from: the variant price, a named list, or a sale. */
  readonly source: "base" | "list" | "sale";
  readonly sku: string;
}
