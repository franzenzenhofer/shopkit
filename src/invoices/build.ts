import { fail } from "../errors/index.ts";
import { assertCents } from "../money/index.ts";
import { splitGross, vatSummary } from "../tax/index.ts";
import type { BuildInvoiceInput, Invoice, InvoiceLine, LineInput } from "./types.ts";

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** True for a real calendar day written "YYYY-MM-DD". */
export const isIsoDate = (text: unknown): text is string => {
  if (typeof text !== "string") return false;
  const match = ISO_DATE.exec(text);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
};

const assertDate = (value: string, label: string): void => {
  if (isIsoDate(value)) return;
  fail({ code: "invoice_bad_date", message: `${label} "${String(value)}" is not a date like 2026-03-01.`,
    fix: `Pass ${label} as YYYY-MM-DD.`, details: { label, value: String(value) } });
};

const buildLine = (input: LineInput, index: number): InvoiceLine => {
  const label = `lines[${index}]`;
  if (!Number.isInteger(input.quantity) || input.quantity < 1) {
    fail({ code: "invoice_bad_quantity", message: `${label}.quantity must be a whole number of 1 or more.`,
      fix: "Pass the number of units, e.g. 2.", details: { index, quantity: input.quantity } });
  }
  assertCents(input.unitGross, `${label}.unitGross`);
  const split = splitGross(input.quantity * input.unitGross, input.rateBp);
  return { id: input.id ?? String(index + 1), description: input.description, quantity: input.quantity,
    unitGross: input.unitGross, rateBp: input.rateBp, ...split,
    ...(input.exemptionNote === undefined ? {} : { exemptionNote: input.exemptionNote }) };
};

const assertUniqueIds = (lines: readonly InvoiceLine[]): void => {
  const ids = lines.map((line) => line.id);
  if (new Set(ids).size === ids.length) return;
  fail({ code: "invoice_duplicate_line_id", message: "Two invoice lines share an id.",
    fix: "Give every line a unique id or leave id out.", details: { ids } });
};

/** Dates of the whole invoice, validated. */
const assertDates = (input: BuildInvoiceInput): void => {
  assertDate(input.issueDate, "issueDate");
  if (typeof input.deliveryDate === "string") return assertDate(input.deliveryDate, "deliveryDate");
  assertDate(input.deliveryDate.from, "deliveryDate.from");
  assertDate(input.deliveryDate.to, "deliveryDate.to");
};

/**
 * Builds complete invoice DATA from VAT-inclusive unit prices: per-line net/VAT/gross, totals per VAT rate and
 * overall totals. Does not judge legal completeness: run `checkInvoice` on the result.
 */
export const buildInvoice = (input: BuildInvoiceInput): Invoice => {
  if (input.lines.length === 0) {
    fail({ code: "invoice_no_lines", message: "An invoice needs at least one line.", fix: "Pass one or more lines." });
  }
  assertDates(input);
  const lines = input.lines.map(buildLine);
  assertUniqueIds(lines);
  const summary = vatSummary(lines);
  return { kind: "invoice", number: input.number, issueDate: input.issueDate, deliveryDate: input.deliveryDate,
    currency: input.currency, seller: input.seller, ...(input.buyer === undefined ? {} : { buyer: input.buyer }),
    lines, rates: summary.rates, totals: summary.totals,
    ...(input.reverseCharge === undefined ? {} : { reverseCharge: input.reverseCharge }),
    ...(input.vatTotalEur === undefined ? {} : { vatTotalEur: input.vatTotalEur }),
    ...(input.notes === undefined ? {} : { notes: input.notes }) };
};
