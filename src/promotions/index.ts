/**
 * Promotion codes as plain data. You store the promotion and count its uses; this module decides whether a code is
 * valid for a cart and how much it takes off, per line. The clock and the use counts are passed in.
 */
import { fail } from "../errors/index.ts";
import { addAll, allocate, assertCents, percentOf, type Cents } from "../money/index.ts";
import { splitGross } from "../tax/index.ts";
import { assertMillis } from "../time/index.ts";

export interface Promotion {
  readonly code: string;
  readonly kind: "percent" | "fixed";
  /** percent: 0..100 (2 decimals ok). fixed: cents. */
  readonly value: number;
  /** Default true. */
  readonly active?: boolean;
  /** Minimum gross of the whole cart (cents). Default 0. */
  readonly minOrder?: Cents;
  /** Window bounds in the same unit as `now` (for example ms since epoch). Both ends inclusive. null = open. */
  readonly validFrom?: number | null;
  readonly validTo?: number | null;
  /** Total redemptions across all customers; null = unlimited. */
  readonly maxUses?: number | null;
  readonly perCustomerLimit?: number | null;
  /** Line ids the promotion applies to; empty or missing = every line. */
  readonly lineIds?: readonly string[];
}

/** One cart line as `cartTotals(cart).lines` gives it (extra fields are fine). */
export interface PromotionLine {
  readonly id: string;
  readonly gross: Cents;
  readonly rateBp: number;
}

export interface PromotionUsage {
  /** Redemptions so far, counted by you. Required when the promotion has the matching limit. */
  readonly totalUses?: number;
  readonly customerUses?: number;
}

export interface PromotionContext {
  /** The clock, passed in. Same unit as validFrom/validTo. */
  readonly now: number;
  readonly usage?: PromotionUsage;
}

export type RefusalReason =
  | "inactive" | "not_started" | "expired" | "min_order" | "max_uses" | "customer_limit" | "no_eligible_items";

export type Validation =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: RefusalReason; readonly message: string };

export interface DiscountedLine {
  readonly id: string;
  readonly rateBp: number;
  readonly discount: Cents;
  /** Gross after the discount, never below 0. */
  readonly gross: Cents;
  readonly net: Cents;
  readonly vat: Cents;
}

export type PromotionResult =
  | { readonly ok: true; readonly discount: Cents; readonly gross: Cents; readonly net: Cents; readonly vat: Cents;
      readonly lines: readonly DiscountedLine[] }
  | { readonly ok: false; readonly reason: RefusalReason; readonly message: string };

const MESSAGES: Readonly<Record<RefusalReason, string>> = {
  inactive: "This promo code is not active.",
  not_started: "This promo code is not valid yet.",
  expired: "This promo code has expired.",
  min_order: "The cart is below the minimum order value of this promo code.",
  max_uses: "This promo code has been used up.",
  customer_limit: "You have already used this promo code the allowed number of times.",
  no_eligible_items: "This promo code does not apply to anything in the cart.",
};
const PERCENT_MAX = 100;

/** "  save10 " -> "SAVE10": trims and upper-cases, so customers can type it any way. */
export const normalizeCode = (code: string): string => code.trim().toUpperCase();

/** A readable sentence for a refusal reason, safe to show to a customer. */
export const refusalMessage = (reason: RefusalReason): string => MESSAGES[reason];

const refuse = (reason: RefusalReason): { ok: false; reason: RefusalReason; message: string } =>
  ({ ok: false, reason, message: MESSAGES[reason] });

const assertPromotion = (promotion: Promotion): void => {
  const bad = promotion.kind === "percent"
    ? !(Number.isFinite(promotion.value) && promotion.value >= 0 && promotion.value <= PERCENT_MAX
      && Math.abs(promotion.value * 100 - Math.round(promotion.value * 100)) < 1e-6)
    : !Number.isSafeInteger(promotion.value) || promotion.value < 0;
  if (promotion.kind !== "percent" && promotion.kind !== "fixed") {
    fail({ code: "promo_bad_definition", message: `Promotion ${promotion.code} has unknown kind "${String(promotion.kind)}".`,
      fix: 'Use kind "percent" or "fixed".' });
  }
  if (bad) {
    fail({ code: "promo_bad_definition", message: `Promotion ${promotion.code} has an invalid value ${promotion.value}.`,
      fix: promotion.kind === "percent" ? "Percent must be between 0 and 100." : "A fixed value is whole cents, 0 or more." });
  }
};

/** A limit that is not a number would never be reached: refuse the definition instead. */
const assertLimits = (promotion: Promotion): void => {
  for (const field of ["minOrder", "validFrom", "validTo", "maxUses", "perCustomerLimit"] as const) {
    const value = promotion[field];
    if (value != null && !Number.isFinite(value)) {
      fail({ code: "promo_bad_definition", message: `Promotion ${promotion.code} has an invalid ${field} ${String(value)}.`,
        fix: `Pass a number for ${field}, or leave it out.` });
    }
  }
};

/** True when the limit is reached. A limit without a count cannot be checked, so it throws instead of passing. */
const usedUp = (limit: number | null | undefined, uses: number | undefined, field: keyof PromotionUsage): boolean => {
  if (limit == null) return false;
  if (uses === undefined || !Number.isSafeInteger(uses) || uses < 0) {
    return fail({ code: "promo_usage_missing", message: `This promotion has a use limit, but usage.${field} is ${String(uses)}.`,
      fix: `Count the redemptions in your store and pass usage: { ${field}: n } (0 for the first one).` });
  }
  return uses >= limit;
};

const grossOf = (lines: readonly PromotionLine[]): Cents => addAll(lines.map((line) => assertCents(line.gross, `gross of ${line.id}`)));

/**
 * Is this promotion usable now, for a cart worth `orderGross`? Checks in order: active, window, max uses, per
 * customer limit, minimum order. Returns a typed reason instead of throwing: a refusal is a normal answer.
 */
export const validatePromotion = (promotion: Promotion, orderGross: Cents, context: PromotionContext): Validation => {
  assertPromotion(promotion);
  assertLimits(promotion);
  assertCents(orderGross, "orderGross");
  const { usage = {} } = context;
  const now = assertMillis(context.now, "now", "promo_bad_time");
  if (promotion.active === false) return refuse("inactive");
  if (promotion.validFrom != null && now < promotion.validFrom) return refuse("not_started");
  if (promotion.validTo != null && now > promotion.validTo) return refuse("expired");
  if (usedUp(promotion.maxUses, usage.totalUses, "totalUses")) return refuse("max_uses");
  if (usedUp(promotion.perCustomerLimit, usage.customerUses, "customerUses")) return refuse("customer_limit");
  if (orderGross < (promotion.minOrder ?? 0)) return refuse("min_order");
  return { ok: true };
};

const wantedDiscount = (promotion: Promotion, eligibleGross: Cents): Cents => {
  const wanted = promotion.kind === "percent" ? percentOf(eligibleGross, promotion.value) : promotion.value;
  return Math.max(0, Math.min(wanted, eligibleGross));
};

/**
 * Applies a promotion to cart lines (`cartTotals(cart)` works as input). The discount is percent of the eligible
 * gross, or the fixed amount, never above the eligible gross; it is spread over the eligible lines by their gross
 * (largest remainder) so the shares add up exactly and no line goes below 0. Net and VAT of each line are
 * recomputed from the reduced gross. Refusals come back as `{ ok: false, reason, message }`.
 */
export const applyPromotion = (totals: { readonly lines: readonly PromotionLine[] }, promotion: Promotion,
  context: PromotionContext): PromotionResult => {
  const check = validatePromotion(promotion, grossOf(totals.lines), context);
  if (!check.ok) return check;
  const scope = promotion.lineIds ?? [];
  const eligible = totals.lines.filter((line) => (scope.length === 0 || scope.includes(line.id)) && line.gross > 0);
  if (eligible.length === 0) return refuse("no_eligible_items");
  const eligibleGross = grossOf(eligible);
  const shares = allocate(wantedDiscount(promotion, eligibleGross), eligible.map((line) => line.gross));
  const discountOf = new Map(eligible.map((line, index) => [line, shares[index] ?? 0]));
  const lines = totals.lines.map((line): DiscountedLine => {
    const discount = discountOf.get(line) ?? 0;
    return { id: line.id, rateBp: line.rateBp, discount, ...splitGross(line.gross - discount, line.rateBp) };
  });
  return { ok: true, discount: addAll(lines.map((line) => line.discount)), lines,
    gross: addAll(lines.map((line) => line.gross)), net: addAll(lines.map((line) => line.net)),
    vat: addAll(lines.map((line) => line.vat)) };
};
