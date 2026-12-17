/**
 * Money as integer cents. Every amount is a whole number of the smallest unit (cents); floats never carry money.
 * Currency-agnostic: the currency is only a label used when formatting or parsing text.
 */
import { fail } from "../errors/index.ts";

/** An amount in integer cents. */
export type Cents = number;

export interface CentsRange {
  readonly min?: number;
  readonly max?: number;
}

export interface MoneyFormat {
  /** BCP 47 locale for the number format. Default "de-AT". */
  readonly locale?: string;
  /** Currency label appended after the number, ISO code or any label such as "FES". Default "EUR". "" = none. */
  readonly currency?: string;
}

export interface ParseMoneyOptions {
  /** A currency label that may follow the number ("12,50 EUR"). Matched case-insensitively. */
  readonly currency?: string;
  /** Accept a leading "-". Default false. */
  readonly allowNegative?: boolean;
}

export const DEFAULT_LOCALE = "de-AT";
export const DEFAULT_CURRENCY = "EUR";
const CENTS_PER_UNIT = 100;
const BP_BASE = 10_000;
const MAX_DECIMALS = 2;

/** True for a safe integer inside the range (default min 0, max Number.MAX_SAFE_INTEGER). */
export const isCents = (value: unknown, range: CentsRange = {}): value is Cents => {
  const { min = 0, max = Number.MAX_SAFE_INTEGER } = range;
  return typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;
};

/** Returns the value when it is valid cents, otherwise throws `money_not_cents` naming `label`. */
export const assertCents = (value: unknown, label: string, range: CentsRange = {}): Cents => {
  if (isCents(value, range)) return value;
  return fail({ code: "money_not_cents", message: `${label} must be a whole number of cents, got ${String(value)}.`,
    fix: `Pass ${label} as an integer number of cents (12.50 is 1250)${range.min === undefined ? " that is not negative" : ""}.`,
    details: { label, value: String(value) } });
};

/** 12.5 -> 1250 (rounded to the nearest cent). */
export const toCents = (amount: number): Cents => {
  if (!Number.isFinite(amount)) return fail({ code: "money_not_cents", message: `Cannot convert ${String(amount)} to cents.`,
    fix: "Pass a finite number." });
  const scaled = amount * CENTS_PER_UNIT;
  const rounded = Math.sign(scaled) * Math.round(Math.abs(scaled));
  if (!Number.isSafeInteger(rounded)) return fail({ code: "money_not_cents", message: `${String(amount)} is too large to be cents.`,
    fix: "Pass an amount below 90 trillion." });
  return rounded === 0 ? 0 : rounded;
};

/** 1250 -> 12.5. For display maths only, never for storing money. */
export const fromCents = (cents: Cents): number => assertCents(cents, "cents", { min: -Number.MAX_SAFE_INTEGER }) / CENTS_PER_UNIT;

/** -1250 -> "-12.50": plain digits for files, feeds and QR codes, no currency and no thousands separator. */
export const decimalString = (cents: Cents, separator: "." | "," = "."): string => {
  const abs = Math.abs(assertCents(cents, "cents", { min: -Number.MAX_SAFE_INTEGER }));
  return `${cents < 0 ? "-" : ""}${Math.floor(abs / CENTS_PER_UNIT)}${separator}${String(abs % CENTS_PER_UNIT).padStart(2, "0")}`;
};

/** value * numerator / denominator, rounded half away from zero, exact (BigInt inside, no float drift). */
export const scaleRound = (value: number, numerator: number, denominator: number): number => {
  if (!Number.isSafeInteger(value) || !Number.isSafeInteger(numerator) || !Number.isSafeInteger(denominator)
    || denominator <= 0) {
    return fail({ code: "money_bad_scale", message: "scaleRound needs integers and a positive denominator.",
      fix: "Pass whole numbers; the denominator must be above 0.", details: { value, numerator, denominator } });
  }
  const product = BigInt(value) * BigInt(numerator);
  const abs = product < 0n ? -product : product;
  const rounded = (2n * abs + BigInt(denominator)) / (2n * BigInt(denominator));
  const result = Number(product < 0n ? -rounded : rounded);
  return Number.isSafeInteger(result) ? result
    : fail({ code: "money_bad_scale", message: "The result is too large to be exact.", fix: "Check the factors.", details: { value, numerator, denominator } });
};

/** Percentage of an amount, rounded half away from zero: percentOf(1050, 20) is 210. Up to 2 decimals in percent. */
export const percentOf = (cents: Cents, percent: number): Cents => {
  const bp = Math.round(percent * CENTS_PER_UNIT);
  if (!Number.isFinite(percent) || Math.abs(percent * CENTS_PER_UNIT - bp) > 1e-6) {
    return fail({ code: "money_bad_percent", message: `Percent ${String(percent)} has more than 2 decimals.`,
      fix: "Use a percent with at most 2 decimals (7.25) or call percentOfBp with basis points." });
  }
  return percentOfBp(cents, bp);
};

/** Basis points of an amount (2000 = 20 %), rounded half away from zero. */
export const percentOfBp = (cents: Cents, bp: number): Cents => scaleRound(cents, bp, BP_BASE);

/** Sum of cents. Every value must be a whole number; an empty list gives 0. */
export const addAll = (values: readonly Cents[]): Cents => {
  const min = -Number.MAX_SAFE_INTEGER;
  const total = values.reduce((sum, value, index) => sum + assertCents(value, `values[${index}]`, { min }), 0);
  return assertCents(total, "sum", { min });
};

/**
 * Splits a total over weights so the parts add up exactly to the total (largest remainder method). Parts with equal
 * remainders go to the earlier weight first. Weights are non-negative whole numbers with a sum above 0.
 */
export const allocate = (total: Cents, weights: readonly number[]): readonly Cents[] => {
  assertCents(total, "total", { min: -Number.MAX_SAFE_INTEGER });
  const sum = weights.reduce((acc, weight, index) => acc + assertCents(weight, `weights[${index}]`), 0);
  if (weights.length === 0 || sum === 0) {
    return fail({ code: "money_bad_weights", message: "allocate needs at least one weight above 0.",
      fix: "Pass weights such as [1, 1, 1] or the line amounts to split by.", details: { weights: [...weights] } });
  }
  const magnitude = BigInt(Math.abs(total));
  const bigSum = BigInt(sum);
  const exact = weights.map((weight) => magnitude * BigInt(weight));
  const parts = exact.map((value) => value / bigSum);
  const leftover = Number(magnitude - parts.reduce((acc, part) => acc + part, 0n));
  const order = exact.map((value, index) => ({ index, rest: value % bigSum }))
    .sort((a, b) => (a.rest === b.rest ? a.index - b.index : a.rest > b.rest ? -1 : 1));
  order.slice(0, leftover).forEach(({ index }) => {
    parts[index] = (parts[index] ?? 0n) + 1n;
  });
  return parts.map((part) => (total < 0 && part !== 0n ? -Number(part) : Number(part)));
};

/** "1.234,56 EUR": cents formatted for a locale with the currency label after the number. Negative gets a "-". */
export const formatMoney = (cents: Cents, format: MoneyFormat = {}): string => {
  assertCents(cents, "cents", { min: -Number.MAX_SAFE_INTEGER });
  const { locale = DEFAULT_LOCALE, currency = DEFAULT_CURRENCY } = format;
  const digits = new Intl.NumberFormat(locale, { minimumFractionDigits: MAX_DECIMALS, maximumFractionDigits: MAX_DECIMALS })
    .format(Math.abs(cents) / CENTS_PER_UNIT);
  const label = currency === "" ? "" : ` ${currency}`;
  return `${cents < 0 ? "-" : ""}${digits}${label}`;
};

const invalidAmount = (text: string, why: string): never => fail({ code: "money_parse",
  message: `"${text}" is not a valid amount: ${why}.`,
  fix: 'Write the amount like "12,50", "12.50" or "1.234,56" with at most 2 decimals.', details: { text } });

const escapeRegex = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const isDigitsOrGrouped = (whole: string, grouping: string): boolean =>
  /^\d+$/.test(whole) || new RegExp(`^\\d{1,3}(?:${escapeRegex(grouping)}\\d{3})+$`).test(whole);

const count = (text: string, char: string): number => text.split(char).length - 1;

/** Splits a number body into whole digits and fraction digits, or throws a parse error. */
const splitBody = (body: string, original: string): { whole: string; frac: string } => {
  const dots = count(body, ".");
  const commas = count(body, ",");
  if (dots + commas === 0) return { whole: body, frac: "" };
  if (dots > 0 && commas > 0) {
    const decimal = body.lastIndexOf(".") > body.lastIndexOf(",") ? "." : ",";
    const parts = body.split(decimal);
    if (parts.length !== 2) return invalidAmount(original, "more than one decimal separator");
    const grouping = decimal === "." ? "," : ".";
    if (!isDigitsOrGrouped(parts[0] ?? "", grouping)) return invalidAmount(original, "misplaced thousands separator");
    return { whole: (parts[0] ?? "").split(grouping).join(""), frac: parts[1] ?? "" };
  }
  const sep = dots > 0 ? "." : ",";
  const parts = body.split(sep);
  if (parts.length > 2) {
    if (!isDigitsOrGrouped(body, sep)) return invalidAmount(original, "misplaced thousands separator");
    return { whole: parts.join(""), frac: "" };
  }
  if ((parts[1] ?? "") === "") return invalidAmount(original, "a decimal separator needs digits after it");
  if ((parts[1] ?? "").length === MAX_DECIMALS + 1) return invalidAmount(original, `"${sep}" with 3 digits is ambiguous (thousands or decimals)`);
  return { whole: parts[0] ?? "", frac: parts[1] ?? "" };
};

/**
 * Strict text to cents: "12,50", "12.50", "1.234,56", "1,234.56", "12" (optionally with the currency label).
 * Throws `money_parse` for anything else: letters, a third decimal, ambiguous "1.234", empty text, a "-" unless allowed.
 */
export const parseMoney = (text: string, options: ParseMoneyOptions = {}): Cents => {
  let body = text.trim();
  if (options.currency !== undefined && body.toLowerCase().endsWith(options.currency.toLowerCase())) {
    body = body.slice(0, body.length - options.currency.length).trim();
  }
  const negative = body.startsWith("-");
  if (negative && options.allowNegative !== true) return invalidAmount(text, "negative amounts are not allowed here");
  if (negative) body = body.slice(1);
  if (!/^[\d.,]+$/.test(body)) return invalidAmount(text, "only digits, one decimal separator and thousands separators are allowed");
  const { whole, frac } = splitBody(body, text);
  if (!/^\d+$/.test(whole)) return invalidAmount(text, "the whole part is missing");
  if (frac !== "" && !/^\d{1,2}$/.test(frac)) return invalidAmount(text, "use 1 or 2 decimals");
  const cents = Number(whole) * CENTS_PER_UNIT + Number(frac.padEnd(MAX_DECIMALS, "0"));
  if (!Number.isSafeInteger(cents)) return invalidAmount(text, "the amount is too large");
  return negative && cents !== 0 ? -cents : cents;
};
