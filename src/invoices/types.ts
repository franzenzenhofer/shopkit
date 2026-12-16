import type { Cents } from "../money/index.ts";
import type { VatSplit } from "../tax/index.ts";

/** Seller or buyer. `address` may span several lines ("Street 1\n1010 Vienna\nAustria"). */
export interface Party {
  readonly name: string;
  readonly address: string;
  /** VAT identification number (UID), e.g. "ATU12345678". */
  readonly vatId?: string;
  /** Buyer only: the buyer buys for their business (needs the buyer UID on invoices above EUR 10,000). */
  readonly isBusiness?: boolean;
  /** Seller only: small business exemption under UStG 6(1) Z 27 (no VAT charged, simplified invoice allowed). */
  readonly smallBusinessExemption?: boolean;
}

/** A delivery day ("2026-03-01") or a period over which the service runs. */
export type DeliveryDate = string | { readonly from: string; readonly to: string };

export interface LineInput {
  /** Stable id for credit notes. Default: the 1-based position as text. */
  readonly id?: string;
  /** Commercial description of the goods or the kind and extent of the service. */
  readonly description: string;
  /** Whole number of units, 1 or more. */
  readonly quantity: number;
  /** Price of ONE unit including VAT, integer cents. */
  readonly unitGross: Cents;
  /** VAT rate in basis points (2000 = 20 %). */
  readonly rateBp: number;
  /** Required reason when rateBp is 0 and the invoice is not reverse charge ("Steuerbefreit gemaess ..."). */
  readonly exemptionNote?: string;
}

export interface InvoiceLine extends VatSplit {
  readonly id: string;
  readonly description: string;
  readonly quantity: number;
  readonly unitGross: Cents;
  readonly rateBp: number;
  readonly exemptionNote?: string;
}

export interface InvoiceRate extends VatSplit {
  readonly rateBp: number;
}

export type InvoiceKind = "invoice" | "credit_note";

/** Complete invoice data, ready to render in any format. All money is integer cents; credit notes are negative. */
export interface Invoice {
  readonly kind: InvoiceKind;
  readonly number: string;
  readonly issueDate: string;
  readonly deliveryDate: DeliveryDate;
  readonly currency: string;
  readonly seller: Party;
  readonly buyer?: Party;
  readonly lines: readonly InvoiceLine[];
  readonly rates: readonly InvoiceRate[];
  readonly totals: VatSplit;
  /** Credit notes: the number of the invoice they correct. */
  readonly creditedInvoiceNumber?: string;
  /** The buyer owes the VAT (UStG 11(1a)); no VAT is shown. */
  readonly reverseCharge?: boolean;
  /** VAT total converted to EUR; required by UStG 11(1) Z 3 lit f when the currency is not EUR. */
  readonly vatTotalEur?: Cents;
  /** Free notes printed under the lines (payment terms, voucher rule, exemption text). */
  readonly notes?: readonly string[];
}

export interface BuildInvoiceInput {
  readonly seller: Party;
  readonly buyer?: Party;
  readonly lines: readonly LineInput[];
  readonly issueDate: string;
  readonly deliveryDate: DeliveryDate;
  readonly number: string;
  readonly currency: string;
  readonly reverseCharge?: boolean;
  readonly vatTotalEur?: Cents;
  readonly notes?: readonly string[];
}

export interface InvoiceIssue {
  /** Dotted path of the missing or wrong field, e.g. "seller.vatId". */
  readonly field: string;
  /** The rule behind it, e.g. "UStG 1994 section 11(1) Z 3 lit i". */
  readonly rule: string;
  readonly message: string;
}
