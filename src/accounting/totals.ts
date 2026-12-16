import { assertCents } from "../money/index.ts";

/** Net, VAT and gross of one invoice line, in integer cents. */
export interface AmountLine {
  readonly vatRateBp: number;
  readonly net: number;
  readonly vat: number;
  readonly gross: number;
}

export interface RateTotal {
  readonly vatRateBp: number;
  readonly net: number;
  readonly vat: number;
  readonly gross: number;
}

export interface DocumentTotals {
  /** One row per VAT rate, lowest rate first. */
  readonly perRate: readonly RateTotal[];
  readonly net: number;
  readonly vat: number;
  readonly gross: number;
}

export interface TotalsInput {
  readonly kind: "invoice" | "credit_note";
  readonly lines: readonly AmountLine[];
}

const EMPTY = { net: 0, vat: 0, gross: 0 } as const;

/**
 * Sums lines per VAT rate (basis points, 2000 = 20 %). A credit note is returned with negative amounts, an invoice
 * with positive ones, whatever the sign of the input lines (lines are magnitudes).
 */
export const documentTotals = (document: TotalsInput): DocumentTotals => {
  const sign = document.kind === "credit_note" ? -1 : 1;
  document.lines.forEach((line) => [line.net, line.vat, line.gross]
    .forEach((value) => assertCents(value, "line amount", { min: -Number.MAX_SAFE_INTEGER })));
  return addByRate(document.lines.map((line) => ({
    vatRateBp: line.vatRateBp, net: sign * Math.abs(line.net), vat: sign * Math.abs(line.vat),
    gross: sign * Math.abs(line.gross),
  })));
};

/** Sums already signed lines per VAT rate. */
const addByRate = (lines: readonly AmountLine[]): DocumentTotals => {
  const byRate = new Map<number, RateTotal>();
  for (const line of lines) {
    const before = byRate.get(line.vatRateBp) ?? { vatRateBp: line.vatRateBp, ...EMPTY };
    byRate.set(line.vatRateBp, {
      vatRateBp: line.vatRateBp, net: before.net + line.net, vat: before.vat + line.vat,
      gross: before.gross + line.gross,
    });
  }
  const perRate = [...byRate.values()].sort((a, b) => a.vatRateBp - b.vatRateBp);
  return {
    perRate,
    net: perRate.reduce((s, r) => s + r.net, 0),
    vat: perRate.reduce((s, r) => s + r.vat, 0),
    gross: perRate.reduce((s, r) => s + r.gross, 0),
  };
};

/** Adds up several documents (invoices positive, credit notes negative) into one per-rate report, e.g. a month. */
export const combineTotals = (documents: readonly TotalsInput[]): DocumentTotals =>
  addByRate(documents.flatMap((doc) => documentTotals(doc).perRate));
