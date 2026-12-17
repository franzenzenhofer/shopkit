import { fail } from "../errors/index.ts";
import { addAll, assertCents, type Cents } from "../money/index.ts";
import { creditNoteSplit, vatSummary, type CreditableLine, type CreditShare } from "../tax/index.ts";
import { isIsoDate } from "./build.ts";
import type { DeliveryDate, Invoice, InvoiceLine } from "./types.ts";

export interface CreditNoteBase {
  /** Number of the credit note (own, unique, consecutive). */
  readonly number: string;
  /** The day you issue the credit note (YYYY-MM-DD). */
  readonly issueDate: string;
  /** Default: the delivery date of the invoice. */
  readonly deliveryDate?: DeliveryDate;
  readonly notes?: readonly string[];
}

/** Credit part of the invoice lines: `{ id, gross }` gives back `gross` cents of that line. */
export interface CreditNoteByLines extends CreditNoteBase {
  readonly lines: readonly { readonly id: string; readonly gross: Cents }[];
}

/** Credit one amount, spread over all lines in proportion to what each line can still give back. */
export interface CreditNoteByAmount extends CreditNoteBase {
  readonly amount: Cents;
}

export type CreditNoteInput = CreditNoteByLines | CreditNoteByAmount;

const shareToLine = (share: CreditShare, source: InvoiceLine): InvoiceLine => ({
  id: source.id, description: source.description, quantity: 1, unitGross: -share.gross, rateBp: share.rateBp,
  gross: -share.gross, net: -share.net, vat: -share.vat,
  ...(source.exemptionNote === undefined ? {} : { exemptionNote: source.exemptionNote }),
});

const creditable = (invoice: Invoice): readonly CreditableLine[] =>
  invoice.lines.map((line) => ({ id: line.id, remainingGross: line.gross, rateBp: line.rateBp }));

const requestedShares = (invoice: Invoice, input: CreditNoteByLines): readonly CreditShare[] => {
  const limits = creditable(invoice);
  if (new Set(input.lines.map((entry) => entry.id)).size !== input.lines.length) {
    fail({ code: "invoice_credit_line", message: "A line is credited twice in one credit note.", fix: "Name every line id once, with its whole credit." });
  }
  const wanted = input.lines.map((entry): CreditableLine => {
    const limit = limits.find((line) => line.id === entry.id);
    assertCents(entry.gross, `credit gross of line ${entry.id}`);
    if (!limit || entry.gross < 1 || entry.gross > limit.remainingGross) {
      return fail({ code: "invoice_credit_line", message: `Line "${entry.id}" cannot be credited with ${entry.gross}.`,
        fix: "Use an id of the invoice and a gross between 1 and the line gross.", details: { id: entry.id } });
    }
    return { id: entry.id, remainingGross: entry.gross, rateBp: limit.rateBp };
  });
  return creditNoteSplit(wanted, addAll(wanted.map((line) => line.remainingGross)));
};

const sharesFor = (invoice: Invoice, input: CreditNoteInput): readonly CreditShare[] => {
  if ("amount" in input) return creditNoteSplit(creditable(invoice), input.amount);
  if (input.lines.length === 0) {
    return fail({ code: "invoice_credit_empty", message: "A credit note needs at least one line.", fix: "Pass lines or amount." });
  }
  return requestedShares(invoice, input);
};

/**
 * Credit note (Gutschrift / Storno-Rechnung) for an invoice: same parties, negative lines, VAT corrected at each
 * line's own rate (uses `tax.creditNoteSplit`). Pass `lines` OR `amount`. It does not know earlier credit notes:
 * keep track of what was credited already and never credit more than the invoice total.
 */
export const buildCreditNote = (invoice: Invoice, input: CreditNoteInput): Invoice => {
  if (invoice.kind !== "invoice") {
    fail({ code: "invoice_credit_of_credit", message: "A credit note cannot be credited again.", fix: "Pass the original invoice." });
  }
  if (!isIsoDate(input.issueDate)) {
    fail({ code: "invoice_bad_date", message: `issueDate "${input.issueDate}" is not a date like 2026-03-01.`, fix: "Pass YYYY-MM-DD." });
  }
  const shares = sharesFor(invoice, input).filter((share) => share.gross > 0);
  const lines = shares.map((share) => shareToLine(share, invoice.lines.find((line) => line.id === share.id) as InvoiceLine));
  const summary = vatSummary(lines);
  return { ...invoice, kind: "credit_note", number: input.number, issueDate: input.issueDate,
    deliveryDate: input.deliveryDate ?? invoice.deliveryDate, lines, rates: summary.rates, totals: summary.totals,
    creditedInvoiceNumber: invoice.number, vatTotalEur: undefined, notes: input.notes };
};
