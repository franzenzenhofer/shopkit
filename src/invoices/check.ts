import { isIsoDate } from "./build.ts";
import type { Invoice, InvoiceIssue, Party } from "./types.ts";

/** Gross total up to which the simplified invoice (Kleinbetragsrechnung) suffices: EUR 400 in cents. */
export const SMALL_INVOICE_LIMIT_CENTS = 40_000;
/** Above this gross total a business buyer's VAT id must be on the invoice: EUR 10,000 in cents. */
export const BUYER_VAT_ID_LIMIT_CENTS = 1_000_000;

const BASE = "UStG 1994 section 11";
const blank = (value: string | undefined): boolean => value === undefined || value.trim() === "";
const issue = (field: string, rule: string, message: string): InvoiceIssue => ({ field, rule: `${BASE}${rule}`, message });

const partyIssues = (party: Party | undefined, path: string, rule: string): readonly InvoiceIssue[] => {
  if (party === undefined) return [issue(path, rule, `${path} (name and address) is missing.`)];
  return [
    ...(blank(party.name) ? [issue(`${path}.name`, rule, `${path}.name is missing.`)] : []),
    ...(blank(party.address) ? [issue(`${path}.address`, rule, `${path}.address is missing.`)] : []),
  ];
};

const dateIssues = (invoice: Invoice, rule: string): readonly InvoiceIssue[] => {
  const day = invoice.deliveryDate;
  const valid = typeof day === "string" ? isIsoDate(day) : isIsoDate(day.from) && isIsoDate(day.to) && day.from <= day.to;
  return valid ? [] : [issue("deliveryDate", rule, "The day of delivery, or the period of the service, is missing or invalid.")];
};

const lineIssues = (invoice: Invoice, rateRule: string): readonly InvoiceIssue[] =>
  invoice.lines.flatMap((line, index) => {
    const path = `lines[${index}]`;
    const reverse = invoice.reverseCharge === true;
    return [
      ...(blank(line.description) ? [issue(`${path}.description`, "(1) Z 3 lit c", "Commercial description of the goods or services is missing.")] : []),
      ...(line.rateBp === 0 && !reverse && blank(line.exemptionNote)
        ? [issue(`${path}.exemptionNote`, rateRule, "A 0 % line needs a note that a VAT exemption applies.")] : []),
    ];
  });

const smallIssues = (invoice: Invoice): readonly InvoiceIssue[] => {
  const rule = "(6)";
  return [
    ...partyIssues(invoice.seller, "seller", rule),
    ...dateIssues(invoice, rule),
    ...lineIssues(invoice, rule),
    ...(invoice.lines.length === 0 ? [issue("lines", rule, "Quantity and description of the goods or services are missing.")] : []),
  ];
};

const currencyIssues = (invoice: Invoice): readonly InvoiceIssue[] =>
  invoice.currency !== "EUR" && invoice.vatTotalEur === undefined && invoice.totals.vat !== 0
    ? [issue("vatTotalEur", "(1) Z 3 lit f", "Invoices in another currency must also show the VAT amount in EUR (vatTotalEur).")] : [];

const buyerIssues = (invoice: Invoice): readonly InvoiceIssue[] => {
  const base = partyIssues(invoice.buyer, "buyer", "(1) Z 3 lit b");
  const needsVatId = invoice.buyer?.isBusiness === true && Math.abs(invoice.totals.gross) > BUYER_VAT_ID_LIMIT_CENTS;
  const reverse = invoice.reverseCharge === true;
  return [
    ...base,
    ...((needsVatId || reverse) && blank(invoice.buyer?.vatId)
      ? [issue("buyer.vatId", reverse ? "(1a)" : "(1) Z 3 lit b",
        reverse ? "Reverse charge needs the buyer's VAT id." : "Above EUR 10,000 a business buyer's VAT id is required.")] : []),
  ];
};

const fullIssues = (invoice: Invoice): readonly InvoiceIssue[] => [
  ...partyIssues(invoice.seller, "seller", "(1) Z 3 lit a"),
  ...buyerIssues(invoice),
  ...(invoice.lines.length === 0 ? [issue("lines", "(1) Z 3 lit c", "Quantity and description of the goods or services are missing.")] : []),
  ...dateIssues(invoice, "(1) Z 3 lit d"),
  ...lineIssues(invoice, "(1) Z 3 lit e"),
  ...currencyIssues(invoice),
  ...(blank(invoice.seller.vatId) ? [issue("seller.vatId", "(1) Z 3 lit i",
    "The seller's VAT id is required when the seller makes supplies with a right to input tax deduction.")] : []),
];

const commonIssues = (invoice: Invoice): readonly InvoiceIssue[] => [
  ...(isIsoDate(invoice.issueDate) ? [] : [issue("issueDate", "(1) Z 3 lit g", "The issue date is missing or invalid.")]),
  ...(blank(invoice.number) ? [issue("number", "(1) Z 3 lit h", "The consecutive invoice number is missing.")] : []),
  ...(invoice.kind === "credit_note" && blank(invoice.creditedInvoiceNumber)
    ? [issue("creditedInvoiceNumber", "(2)", "A credit note must name the invoice it corrects.")] : []),
  ...(invoice.reverseCharge === true && invoice.totals.vat !== 0
    ? [issue("reverseCharge", "(1a)", "Reverse charge: VAT must not be shown separately.")] : []),
];

/** Which rule set applies: the simplified invoice up to EUR 400 gross (EUR only) or for small businesses, else full. */
export const invoiceRuleSet = (invoice: Invoice): "small" | "full" =>
  invoice.seller.smallBusinessExemption === true
  || (invoice.currency === "EUR" && Math.abs(invoice.totals.gross) <= SMALL_INVOICE_LIMIT_CENTS) ? "small" : "full";

/**
 * Lists what is missing under Austrian law (UStG 1994 section 11): the full invoice (1), or the simplified invoice
 * of (6) up to EUR 400 gross. An empty list means: nothing missing that the kit can see. Not tax advice.
 */
export const checkInvoice = (invoice: Invoice): readonly InvoiceIssue[] => [
  ...commonIssues(invoice),
  ...(invoiceRuleSet(invoice) === "small" ? smallIssues(invoice) : fullIssues(invoice)),
];
