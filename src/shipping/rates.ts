/** Rate rules by zone, weight and order value, a free-shipping threshold and delivery windows. */
import { fail } from "../errors/index.ts";
import { assertCents, type Cents } from "../money/index.ts";
import { normalizeCountry, zoneOf, type Zone, zones as defaultZones } from "./countries.ts";
import { DEFAULT_TIME_ZONE, wallClockOf } from "./calendar.ts";
import { addBusinessDays, type BusinessDayOptions } from "./holidays.ts";

export interface ShippingRule {
  readonly id: string;
  readonly label: string;
  /** Zone ids (see `zones`) this rule applies to. */
  readonly zones: readonly string[];
  /** Parcel weight range in grams: `fromGrams` inclusive (default 0), `toGrams` exclusive (default no limit). */
  readonly fromGrams?: number;
  readonly toGrams?: number;
  /** Gross order value range in cents: `fromGross` inclusive (default 0), `toGross` exclusive (default no limit). */
  readonly fromGross?: Cents;
  readonly toGross?: Cents;
  /** Price in cents when the rule applies. */
  readonly price: Cents;
  /** From this gross order value on the rule costs 0 (the free-shipping threshold). Omit for never free. */
  readonly freeFromGross?: Cents;
  /** Delivery time in business days. */
  readonly deliveryDays: { readonly min: number; readonly max: number };
}

export interface QuoteInput {
  readonly country: string;
  readonly weightGrams: number;
  readonly orderGross: Cents;
  readonly rules: readonly ShippingRule[];
  /** Zone table, default `zones`. */
  readonly zones?: readonly Zone[];
  /** When set, the answer carries concrete earliest/latest delivery dates counted from this moment. */
  readonly from?: Date;
  readonly holidays?: BusinessDayOptions["holidays"];
  readonly timeZone?: string;
}

export interface DeliveryWindow {
  readonly minDays: number;
  readonly maxDays: number;
  /** "YYYY-MM-DD", only when `from` was given. */
  readonly earliest?: string;
  readonly latest?: string;
}

export interface ShippingOption {
  readonly ruleId: string;
  readonly label: string;
  readonly zone: string;
  readonly price: Cents;
  readonly free: boolean;
  readonly delivery: DeliveryWindow;
}

const inRange = (value: number, from: number | undefined, to: number | undefined): boolean =>
  value >= (from ?? 0) && (to === undefined || value < to);

const matches = (rule: ShippingRule, zoneId: string, weight: number, gross: Cents): boolean =>
  rule.zones.includes(zoneId) && inRange(weight, rule.fromGrams, rule.toGrams) && inRange(gross, rule.fromGross, rule.toGross);

const deliveryFor = (rule: ShippingRule, input: QuoteInput): DeliveryWindow => {
  const { min, max } = rule.deliveryDays;
  if (input.from === undefined) return { minDays: min, maxDays: max };
  const timeZone = input.timeZone ?? DEFAULT_TIME_ZONE;
  const options = { holidays: input.holidays ?? [], timeZone };
  const day = (days: number): string => wallClockOf(addBusinessDays(input.from as Date, days, options), timeZone).iso;
  return { minDays: min, maxDays: max, earliest: day(min), latest: day(max) };
};

const toOption = (rule: ShippingRule, zone: Zone, input: QuoteInput): ShippingOption => {
  assertCents(rule.price, `rule ${rule.id} price`);
  const free = rule.freeFromGross !== undefined && input.orderGross >= rule.freeFromGross;
  return { ruleId: rule.id, label: rule.label, zone: zone.id, price: free ? 0 : rule.price, free,
    delivery: deliveryFor(rule, input) };
};

/** Cents still missing to reach a free-shipping threshold, 0 when reached. `amountToFreeShipping(3000, 5000)` -> 2000. */
export const amountToFreeShipping = (orderGross: Cents, thresholdGross: Cents): Cents => {
  assertCents(orderGross, "orderGross");
  assertCents(thresholdGross, "thresholdGross");
  return Math.max(0, thresholdGross - orderGross);
};

/**
 * Every shipping option that applies to this parcel, cheapest first (ties: fastest first). Throws `shipping_no_option`
 * when no rule matches, so a missing rule is loud instead of a free or empty shipping step.
 */
export const quoteShipping = (input: QuoteInput): readonly ShippingOption[] => {
  const weight = input.weightGrams;
  if (!Number.isSafeInteger(weight) || weight < 0) {
    return fail({ code: "shipping_bad_weight", message: `Weight ${String(weight)} is not a whole number of grams.`,
      fix: "Pass the parcel weight as integer grams, 0 or more.", details: { weightGrams: weight } });
  }
  assertCents(input.orderGross, "orderGross");
  const country = normalizeCountry(input.country);
  const zone = zoneOf(country, input.zones ?? defaultZones);
  const options = input.rules.filter((rule) => matches(rule, zone.id, weight, input.orderGross))
    .map((rule) => toOption(rule, zone, input))
    .sort((a, b) => a.price - b.price || a.delivery.maxDays - b.delivery.maxDays);
  if (options.length > 0) return options;
  return fail({ code: "shipping_no_option", message: `No shipping rule covers ${country} (zone ${zone.id}), ${weight} g, order ${input.orderGross} cents.`,
    fix: "Add a rule for this zone, weight and order value, or stop selling to this destination.",
    details: { country, zone: zone.id, weightGrams: weight, orderGross: input.orderGross } });
};
