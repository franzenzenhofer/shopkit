/**
 * Immutable cart logic. A cart is plain data: every function takes a cart and returns a new one. No storage, no
 * routes: keep the cart wherever you like (cookie, database, memory) and pass it back in.
 */
import { fail } from "../errors/index.ts";
import { addAll, assertCents, type Cents } from "../money/index.ts";
import { splitGross, vatSummary, type RateSummary, type VatSplit } from "../tax/index.ts";

/** What you put into a cart. `id` is your product id or SKU; `unitPrice` is gross cents per piece. */
export interface CartItemInput {
  readonly id: string;
  readonly name: string;
  readonly unitPrice: Cents;
  /** VAT rate in basis points. Optional: `cartTotals` can also take it from `taxRateOf`. */
  readonly rateBp?: number;
}

export interface CartLine extends CartItemInput {
  readonly quantity: number;
}

export interface Cart {
  readonly lines: readonly CartLine[];
}

export interface CartOptions {
  /** Highest quantity of one line. Default: no limit. */
  readonly maxQuantity?: number;
  /** Highest number of different lines. Default: no limit. */
  readonly maxLines?: number;
}

export interface TotalsOptions {
  /** Rate for a line (basis points). Wins over `line.rateBp`. A line without any rate is taxed at 0. */
  readonly taxRateOf?: (line: CartLine) => number;
}

export interface TotalLine extends VatSplit {
  readonly id: string;
  readonly name: string;
  readonly quantity: number;
  readonly unitPrice: Cents;
  readonly rateBp: number;
}

export interface CartTotals extends VatSplit {
  readonly lines: readonly TotalLine[];
  /** Number of pieces (sum of quantities). */
  readonly count: number;
  readonly byRate: readonly RateSummary[];
}

export const emptyCart = (): Cart => ({ lines: [] });

const cartError = (code: string, message: string, fix: string, details: Record<string, unknown> = {}): never =>
  fail({ code, message, fix, details });

const checkItem = (item: CartItemInput): void => {
  if (typeof item.id !== "string" || item.id === "") {
    cartError("cart_invalid_item", "A cart item needs a non-empty id.", "Pass the product id or SKU as `id`.");
  }
  assertCents(item.unitPrice, `unitPrice of ${item.id}`);
  if (item.rateBp !== undefined && (!Number.isSafeInteger(item.rateBp) || item.rateBp < 0)) {
    cartError("cart_invalid_item", `Item ${item.id} has an invalid rateBp.`, "Use whole basis points, 2000 = 20 %.");
  }
};

const checkQuantity = (id: string, quantity: number, options: CartOptions): void => {
  if (!Number.isSafeInteger(quantity) || quantity < 1) {
    cartError("cart_invalid_quantity", `Quantity of ${id} must be a whole number of at least 1, got ${String(quantity)}.`,
      "Pass a positive integer; use removeItem or setQuantity(..., 0) to remove a line.", { id, quantity });
  }
  if (options.maxQuantity !== undefined && quantity > options.maxQuantity) {
    cartError("cart_quantity_limit", `At most ${options.maxQuantity} of ${id} per cart, got ${quantity}.`,
      `Order ${options.maxQuantity} or fewer.`, { id, quantity, maxQuantity: options.maxQuantity });
  }
};

const findLine = (cart: Cart, id: string): CartLine | undefined => cart.lines.find((line) => line.id === id);

const replaceLine = (cart: Cart, line: CartLine): Cart => ({
  lines: cart.lines.map((existing) => (existing.id === line.id ? line : existing)),
});

/** Adds `quantity` (default 1) of an item. An item that is already in the cart gets its quantity increased. */
export const addItem = (cart: Cart, item: CartItemInput, quantity = 1, options: CartOptions = {}): Cart => {
  checkItem(item);
  checkQuantity(item.id, quantity, {});
  const existing = findLine(cart, item.id);
  checkQuantity(item.id, (existing?.quantity ?? 0) + quantity, options);
  if (existing !== undefined) {
    if (existing.unitPrice !== item.unitPrice) {
      return cartError("cart_price_changed", `${item.id} is in the cart at ${existing.unitPrice} but was added at ${item.unitPrice}.`,
        "Remove the line first, or add the item with the price already in the cart.", { id: item.id });
    }
    return replaceLine(cart, { ...existing, quantity: existing.quantity + quantity });
  }
  if (options.maxLines !== undefined && cart.lines.length >= options.maxLines) {
    return cartError("cart_too_many_lines", `At most ${options.maxLines} different items per cart.`,
      "Remove an item before adding another.", { maxLines: options.maxLines });
  }
  return { lines: [...cart.lines, { ...item, quantity }] };
};

/** Sets the quantity of a line; 0 removes it. Throws `cart_line_missing` when the item is not in the cart. */
export const setQuantity = (cart: Cart, id: string, quantity: number, options: CartOptions = {}): Cart => {
  const existing = findLine(cart, id);
  if (existing === undefined) {
    return cartError("cart_line_missing", `${id} is not in the cart.`, "Add the item first with addItem.", { id });
  }
  if (quantity === 0) return removeItem(cart, id);
  checkQuantity(id, quantity, options);
  return replaceLine(cart, { ...existing, quantity });
};

/** Removes a line. Throws `cart_line_missing` when the item is not in the cart. */
export const removeItem = (cart: Cart, id: string): Cart => {
  if (findLine(cart, id) === undefined) {
    return cartError("cart_line_missing", `${id} is not in the cart.`, "Check the id; the cart holds: "
      + (cart.lines.map((line) => line.id).join(", ") || "nothing"), { id });
  }
  return { lines: cart.lines.filter((line) => line.id !== id) };
};

/**
 * Checks the shape of a stored cart against the same rules. Returns it, or throws. It cannot know your prices: for a cart
 * that was in the browser use `repriceCart`.
 */
export const validateCart = (cart: Cart, options: CartOptions = {}): Cart => {
  const seen = new Set<string>();
  cart.lines.forEach((line) => {
    checkItem(line);
    checkQuantity(line.id, line.quantity, options);
    if (seen.has(line.id)) cartError("cart_duplicate_line", `${line.id} appears twice.`, "Merge duplicate lines.", { id: line.id });
    seen.add(line.id);
  });
  if (options.maxLines !== undefined && cart.lines.length > options.maxLines) {
    cartError("cart_too_many_lines", `At most ${options.maxLines} different items per cart.`, "Remove items.");
  }
  return cart;
};

/**
 * The same cart with today's name, price and VAT rate of every item; only ids and quantities are kept. Use it for every
 * cart that was outside your server (cookie, browser storage, request): its prices are whatever the visitor wrote there.
 * `itemOf` looks an id up in YOUR catalog. Throws `cart_item_unknown` when it returns undefined.
 */
export const repriceCart = (cart: Cart, itemOf: (id: string) => CartItemInput | undefined, options: CartOptions = {}): Cart =>
  validateCart({ lines: cart.lines.map(({ id, quantity }): CartLine => {
    const item = itemOf(id) ?? cartError("cart_item_unknown", `${id} is not for sale.`, "Remove it from the cart.", { id });
    return { ...item, id, quantity };
  }) }, options);

const rateOf = (line: CartLine, options: TotalsOptions): number => options.taxRateOf?.(line) ?? line.rateBp ?? 0;

/**
 * Line and cart totals, gross with VAT split per line (same split as an invoice would use). Gross of a line is
 * `unitPrice * quantity`; cart gross, net and VAT are the sums of the lines. `byRate` is the VAT table. A line with a
 * negative or fractional quantity or price throws.
 */
export const cartTotals = (cart: Cart, options: TotalsOptions = {}): CartTotals => {
  const lines = cart.lines.map((line): TotalLine => {
    checkItem(line);
    checkQuantity(line.id, line.quantity, {});
    const rateBp = rateOf(line, options);
    return { id: line.id, name: line.name, quantity: line.quantity, unitPrice: line.unitPrice, rateBp,
      ...splitGross(line.unitPrice * line.quantity, rateBp) };
  });
  const { rates, totals } = vatSummary(lines);
  return { lines, count: addAll(lines.map((line) => line.quantity)), byRate: rates, ...totals };
};
