import { AUSTRIAN_EXAMPLE_CHART, type ChartOfAccounts } from "./chart.ts";
import { fail } from "../errors/index.ts";
import { assertCents } from "../money/index.ts";
import { formatCents, type CsvCell } from "./csv.ts";

export interface JournalLine {
  readonly category: string;
  readonly vatRateBp: number;
  readonly net: number;
  readonly vat: number;
  readonly gross: number;
}

/** An invoice or credit note to book. Line amounts are magnitudes (signs are ignored); `kind` sets the direction. */
export interface JournalDocument {
  readonly kind: "invoice" | "credit_note";
  readonly number: string;
  /** Booking date, YYYY-MM-DD. */
  readonly date: string;
  readonly text: string;
  readonly lines: readonly JournalLine[];
}

/** One booking: `account` takes the gross on side `side`, `contraAccount` the net, `vatAccount` the VAT, opposite. */
export interface JournalRow {
  readonly date: string;
  readonly document: string;
  readonly account: string;
  readonly contraAccount: string;
  /** "S" = account debited (invoice), "H" = account credited (credit note). */
  readonly side: "S" | "H";
  readonly net: number;
  readonly vat: number;
  readonly gross: number;
  readonly vatCode: string;
  readonly vatAccount: string;
  readonly text: string;
}

export interface Posting {
  readonly document: string;
  readonly account: string;
  readonly debit: number;
  readonly credit: number;
}

const vatCodeOf = (chart: ChartOfAccounts, rateBp: number): string => chart.vatCodes[rateBp] ?? String(rateBp / 100);

const rowOf = (chart: ChartOfAccounts, doc: JournalDocument, line: JournalLine): JournalRow => {
  const category = Object.hasOwn(chart.revenue, line.category) ? line.category : chart.fallbackCategory;
  const vat = Math.abs(line.vat);
  return { date: doc.date, document: doc.number, account: chart.clearing, contraAccount: chart.revenue[category] ?? "",
    side: doc.kind === "invoice" ? "S" : "H", net: Math.abs(line.net), vat, gross: Math.abs(line.gross),
    vatCode: vatCodeOf(chart, line.vatRateBp), vatAccount: vat === 0 ? "" : chart.vat, text: doc.text };
};

const checkLine = (doc: JournalDocument, line: JournalLine): void => {
  const min = -Number.MAX_SAFE_INTEGER;
  const [net, vat, gross] = [line.net, line.vat, line.gross]
    .map((value, index) => assertCents(value, `${doc.number} ${["net", "vat", "gross"][index]}`, { min }));
  if (Math.abs(net ?? 0) + Math.abs(vat ?? 0) !== Math.abs(gross ?? 0)) {
    fail({ code: "journal_line_unbalanced", message: `Line of ${doc.number}: net ${line.net} + vat ${line.vat} is not gross ${line.gross}.`,
      fix: "Split each line with splitGross so net + vat equals gross exactly." });
  }
};

/** Turns invoices and credit notes into booking rows, one per non-empty line, in document order. */
export const buildJournal = (documents: readonly JournalDocument[],
  chart: ChartOfAccounts = AUSTRIAN_EXAMPLE_CHART): readonly JournalRow[] =>
  documents.flatMap((doc) => doc.lines.map((line) => {
    checkLine(doc, line);
    return line;
  }).filter((line) => line.gross !== 0).map((line) => rowOf(chart, doc, line)));

/** Expands booking rows into debit/credit postings per account. Debits and credits of every document are equal. */
export const journalPostings = (rows: readonly JournalRow[]): readonly Posting[] =>
  rows.flatMap((row): Posting[] => {
    const debitSide = row.side === "S";
    const main = debitSide ? { debit: row.gross, credit: 0 } : { debit: 0, credit: row.gross };
    const opposite = (amount: number) => (debitSide ? { debit: 0, credit: amount } : { debit: amount, credit: 0 });
    return [
      { document: row.document, account: row.account, ...main },
      { document: row.document, account: row.contraAccount, ...opposite(row.net) },
      ...(row.vat === 0 ? [] : [{ document: row.document, account: row.vatAccount, ...opposite(row.vat) }]),
    ];
  });

/** True when total debits equal total credits. */
export const isBalanced = (postings: readonly Posting[]): boolean =>
  postings.reduce((sum, p) => sum + p.debit - p.credit, 0) === 0;

const HEADER = ["Umsatz (brutto)", "Soll/Haben", "WKZ", "Konto", "Gegenkonto", "BU-Schluessel", "Belegdatum", "Belegfeld 1",
  "Buchungstext", "Netto", "Steuer", "Steuerkonto"] as const;

export interface JournalCsvOptions {
  /** Currency code in the WKZ column, default "EUR". */
  readonly currency?: string;
  /** Decimal separator of the amounts, default "," (German). */
  readonly decimalSeparator?: "." | ",";
}

/** Rows for `toCsv` in a DATEV-like column layout (header first). */
export const journalCsvRows = (rows: readonly JournalRow[],
  options: JournalCsvOptions = {}): readonly (readonly CsvCell[])[] => {
  const sep = options.decimalSeparator ?? ",";
  return [HEADER, ...rows.map((r): readonly CsvCell[] => [formatCents(r.gross, sep), r.side, options.currency ?? "EUR",
    r.account, r.contraAccount, r.vatCode, r.date, r.document, r.text, formatCents(r.net, sep), formatCents(r.vat, sep),
    r.vatAccount])];
};
