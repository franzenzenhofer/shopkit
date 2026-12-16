/** A configurable chart of accounts: which account gets which revenue, VAT and clearing booking. */
export interface ChartOfAccounts {
  /** Account where customer payments land (debited by an invoice, credited by a credit note). */
  readonly clearing: string;
  /** Account that collects the VAT charged. */
  readonly vat: string;
  /** Revenue or liability account per line category. */
  readonly revenue: Readonly<Record<string, string>>;
  /** Category used when a line's category has no account. */
  readonly fallbackCategory: string;
  /** VAT code per rate in basis points; unknown rates use the percentage as text. */
  readonly vatCodes: Readonly<Record<number, string>>;
}

/** An Austrian-style example: 4000 revenue 20 %, 3520 liability for multi-purpose vouchers, 3500 VAT, 2800 clearing. */
export const AUSTRIAN_EXAMPLE_CHART: ChartOfAccounts = {
  clearing: "2800",
  vat: "3500",
  revenue: { goods: "4000", multi_purpose_voucher: "3520" },
  fallbackCategory: "goods",
  vatCodes: { 2000: "20", 1000: "10", 0: "0" },
};
