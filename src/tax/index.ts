/**
 * VAT maths on gross (VAT-inclusive) amounts in integer cents. Rates are basis points (2000 = 20 %).
 * VAT is always gross - net, so net + vat equals gross exactly.
 */
import { fail } from "../errors/index.ts";
import { addAll, allocate, assertCents, scaleRound, type Cents } from "../money/index.ts";

export const BP_BASE = 10_000;

export interface VatSplit {
  readonly gross: Cents;
  readonly net: Cents;
  readonly vat: Cents;
}

export interface GrossLine {
  readonly gross: Cents;
  readonly rateBp: number;
}

export type TaxedLine<T extends GrossLine = GrossLine> = T & VatSplit;

export interface RateSummary extends VatSplit {
  readonly rateBp: number;
}

export interface VatSummary {
  readonly rates: readonly RateSummary[];
  readonly totals: VatSplit;
}

export type VoucherType = "multi_purpose" | "single_purpose";

export interface VoucherVatRule {
  readonly type: VoucherType;
  /** Is VAT charged when the voucher is sold? Multi-purpose: no, single-purpose: yes. */
  readonly vatDueAtSale: boolean;
  /** Rate to charge on the sale itself: the given rate for single-purpose, 0 for multi-purpose. */
  readonly saleRateBp: number;
  /** Rate to charge when the voucher is redeemed for goods: the given rate for multi-purpose, 0 for single-purpose. */
  readonly redemptionRateBp: number;
  /** Sentence for an invoice or receipt line. */
  readonly note: string;
}

export interface CreditableLine {
  readonly id: string;
  /** What this line can still give back, gross. */
  readonly remainingGross: Cents;
  readonly rateBp: number;
}

export interface CreditShare extends VatSplit {
  readonly id: string;
  readonly rateBp: number;
}

export const MULTI_PURPOSE_NOTE = "Multi-purpose voucher: VAT is due when the voucher is redeemed.";
export const SINGLE_PURPOSE_NOTE = "Single-purpose voucher: VAT charged at sale.";

const assertRate = (rateBp: number): number => {
  if (!Number.isSafeInteger(rateBp) || rateBp < 0 || rateBp > BP_BASE) {
    return fail({ code: "tax_bad_rate", message: `VAT rate ${String(rateBp)} is not valid basis points.`,
      fix: "Pass the rate as whole basis points between 0 and 10000 (20 % is 2000).", details: { rateBp } });
  }
  return rateBp;
};

/** "20 %" from 2000 basis points; `formatRate(1050)` -> "10.5 %". Locale default en-US. */
export const formatRate = (rateBp: number, locale = "en-US"): string =>
  `${(assertRate(rateBp) / 100).toLocaleString(locale)} %`;

/** Splits a VAT-inclusive amount at a rate. `splitGross(12000, 2000)` -> `{ gross: 12000, net: 10000, vat: 2000 }`. */
export const splitGross = (gross: Cents, rateBp: number): VatSplit => {
  assertCents(gross, "gross", { min: -Number.MAX_SAFE_INTEGER });
  const net = scaleRound(gross, BP_BASE, BP_BASE + assertRate(rateBp));
  return { gross, net, vat: gross - net };
};

/** Splits every line at its own rate; keeps all other fields of the line. */
export const splitGrossLines = <T extends GrossLine>(lines: readonly T[]): readonly TaxedLine<T>[] =>
  lines.map((line) => ({ ...line, ...splitGross(line.gross, line.rateBp) }));

const sumSplits = (parts: readonly VatSplit[]): VatSplit => ({
  gross: addAll(parts.map((part) => part.gross)),
  net: addAll(parts.map((part) => part.net)),
  vat: addAll(parts.map((part) => part.vat)),
});

/**
 * Totals per VAT rate (ascending) plus overall totals. Lines are split first, then summed per rate, so the
 * per-rate numbers add up to the totals. Pass lines that are already split (`splitGrossLines`) or raw gross lines.
 */
export const vatSummary = (lines: readonly GrossLine[]): VatSummary => {
  const taxed = splitGrossLines(lines);
  const rates = [...new Set(taxed.map((line) => line.rateBp))].sort((a, b) => a - b)
    .map((rateBp): RateSummary => ({ rateBp, ...sumSplits(taxed.filter((line) => line.rateBp === rateBp)) }));
  return { rates, totals: sumSplits(taxed) };
};

/**
 * VAT treatment of a gift voucher. Single-purpose: VAT at sale. Multi-purpose: no VAT at sale, VAT when it is
 * redeemed. Check with your tax adviser which type your voucher is.
 */
export const voucherVatRule = (type: VoucherType, rateBp: number): VoucherVatRule => {
  assertRate(rateBp);
  if (type === "multi_purpose") {
    return { type, vatDueAtSale: false, saleRateBp: 0, redemptionRateBp: rateBp, note: MULTI_PURPOSE_NOTE };
  }
  if (type === "single_purpose") {
    return { type, vatDueAtSale: true, saleRateBp: rateBp, redemptionRateBp: 0, note: SINGLE_PURPOSE_NOTE };
  }
  return fail({ code: "tax_bad_voucher_type", message: `Unknown voucher type "${String(type)}".`,
    fix: 'Use "multi_purpose" or "single_purpose".', details: { type: String(type) } });
};

/**
 * Spreads a refund over invoice lines in proportion to what each can still give back (largest remainder: exact
 * cents, shares add up to the amount, no share above its line), then splits each share into net and VAT at the
 * line's own rate. Throws `tax_credit_amount` if the amount is below 1 or above the total remaining.
 */
export const creditNoteSplit = (lines: readonly CreditableLine[], amount: Cents): readonly CreditShare[] => {
  const total = addAll(lines.map((line) => assertCents(line.remainingGross, `remainingGross of ${line.id}`)));
  if (!Number.isSafeInteger(amount) || amount < 1 || amount > total) {
    return fail({ code: "tax_credit_amount", message: `Credit amount ${String(amount)} is outside 1..${total}.`,
      fix: "Credit at least 1 cent and at most what the lines can still give back.", details: { amount, total } });
  }
  const shares = allocate(amount, lines.map((line) => line.remainingGross));
  return lines.map((line, index) => ({ id: line.id, rateBp: line.rateBp, ...splitGross(shares[index] ?? 0, line.rateBp) }));
};
