import { formatMoney } from "../money/index.ts";
import { formatRate } from "../tax/index.ts";
import type { Invoice, Party } from "./types.ts";

export interface InvoiceTextOptions {
  /** BCP 47 locale. Texts exist in German ("de...") and English (anything else). Default "de-AT". */
  readonly locale?: string;
}

interface Labels {
  readonly invoice: string; readonly creditNote: string; readonly number: string; readonly date: string;
  readonly delivery: string; readonly seller: string; readonly buyer: string; readonly vatId: string;
  readonly credits: string; readonly net: string; readonly vat: string; readonly gross: string; readonly total: string;
  readonly reverse: string; readonly exempt: string; readonly period: string;
}

const DE: Labels = { invoice: "Rechnung", creditNote: "Gutschrift", number: "Nummer", date: "Datum",
  delivery: "Lieferung/Leistung", seller: "Von", buyer: "An", vatId: "UID", credits: "Korrigiert Rechnung",
  net: "Netto", vat: "USt", gross: "Brutto", total: "Gesamt",
  reverse: "Reverse Charge: Die Steuerschuld geht auf den Leistungsempfänger über.", exempt: "Steuerbefreit", period: "bis" };
const EN: Labels = { invoice: "Invoice", creditNote: "Credit note", number: "Number", date: "Date",
  delivery: "Delivery/service", seller: "From", buyer: "To", vatId: "VAT ID", credits: "Corrects invoice",
  net: "Net", vat: "VAT", gross: "Gross", total: "Total", reverse: "Reverse charge: the customer owes the VAT.",
  exempt: "VAT exempt", period: "to" };

const partyText = (label: string, party: Party | undefined, l: Labels): readonly string[] => {
  if (party === undefined) return [];
  return [`${label}: ${party.name}`, ...party.address.split("\n").map((row) => `  ${row}`),
    ...(party.vatId === undefined ? [] : [`  ${l.vatId}: ${party.vatId}`])];
};

const deliveryText = (invoice: Invoice, l: Labels): string =>
  typeof invoice.deliveryDate === "string" ? invoice.deliveryDate : `${invoice.deliveryDate.from} ${l.period} ${invoice.deliveryDate.to}`;

const lineTexts = (invoice: Invoice, locale: string, l: Labels): readonly string[] => {
  const money = (cents: number): string => formatMoney(cents, { locale, currency: invoice.currency });
  return invoice.lines.map((line) => {
    const rate = line.rateBp === 0 ? l.exempt : formatRate(line.rateBp, locale);
    const note = line.exemptionNote === undefined ? "" : ` (${line.exemptionNote})`;
    return `${line.quantity} x ${line.description}  ${money(line.unitGross)}  ${rate}  = ${money(line.gross)}${note}`;
  });
};

const rateTexts = (invoice: Invoice, locale: string, l: Labels): readonly string[] => {
  const money = (cents: number): string => formatMoney(cents, { locale, currency: invoice.currency });
  return invoice.rates.map((rate) =>
    `${formatRate(rate.rateBp, locale)}: ${l.net} ${money(rate.net)}, ${l.vat} ${money(rate.vat)}, ${l.gross} ${money(rate.gross)}`);
};

const headerTexts = (invoice: Invoice, l: Labels): readonly string[] => [
  `${invoice.kind === "invoice" ? l.invoice : l.creditNote} ${l.number} ${invoice.number}`,
  `${l.date}: ${invoice.issueDate}`,
  `${l.delivery}: ${deliveryText(invoice, l)}`,
  ...(invoice.creditedInvoiceNumber === undefined ? [] : [`${l.credits} ${invoice.creditedInvoiceNumber}`]),
];

/** Plain-text invoice for mail bodies. Text only, no HTML. Locale "de..." gives German, anything else English. */
export const invoiceText = (invoice: Invoice, options: InvoiceTextOptions = {}): string => {
  const locale = options.locale ?? "de-AT";
  const l = locale.toLowerCase().startsWith("de") ? DE : EN;
  const total = formatMoney(invoice.totals.gross, { locale, currency: invoice.currency });
  return [
    ...headerTexts(invoice, l),
    "", ...partyText(l.seller, invoice.seller, l), ...partyText(l.buyer, invoice.buyer, l),
    "", ...lineTexts(invoice, locale, l), "", ...rateTexts(invoice, locale, l), `${l.total}: ${total}`,
    ...(invoice.reverseCharge === true ? ["", l.reverse] : []),
    ...(invoice.notes ?? []).flatMap((note) => ["", note]),
  ].join("\n");
};
