# invoices

Invoice DATA (no rendering) for Austrian shops: lines with net/VAT/gross, totals per VAT rate, a legal completeness
check, credit notes, a plain-text rendering for mails and the SEPA payment QR payload. Uses `money`, `tax`.
Not tax advice: have your tax adviser confirm your invoice content.

```ts
import { buildInvoice, checkInvoice, buildCreditNote, invoiceText, epcQrPayload } from "@franzai/shopkit/invoices";
```

## Exports

- `buildInvoice({ seller, buyer?, lines, issueDate, deliveryDate, number, currency, reverseCharge?, vatTotalEur?, notes? })`
  -> `Invoice`. Lines are `{ description, quantity, unitGross, rateBp, id?, exemptionNote? }` with VAT-INCLUSIVE unit
  prices in cents. Dates are `"YYYY-MM-DD"`; `deliveryDate` may be `{ from, to }`. Each line gets `net`, `vat`, `gross`;
  the invoice gets `rates` (per VAT rate) and `totals`.
  `buildInvoice({ ..., lines: [{ description: "Tea", quantity: 2, unitGross: 5990, rateBp: 2000 }] }).totals.gross` -> `11980`.
- `checkInvoice(invoice)` -> `InvoiceIssue[]` (`{ field, rule, message }`), empty when nothing is missing. Applies the full
  invoice rules (section 11(1)) or, up to EUR 400 gross in EUR or for the small business exemption, the simplified
  invoice rules (section 11(6)). It checks: seller and buyer name and address, buyer UID above EUR 10,000 for business
  buyers, quantity and description, delivery date or period, exemption note on 0 % lines, VAT in EUR for other
  currencies, issue date, consecutive number, seller UID, reverse charge buyer UID.
  `checkInvoice(inv).map((i) => i.field)` -> `["seller.vatId"]`.
- `invoiceRuleSet(invoice)` -> `"small" | "full"`; `SMALL_INVOICE_LIMIT_CENTS` (40000), `BUYER_VAT_ID_LIMIT_CENTS` (1000000).
- `buildCreditNote(invoice, { number, issueDate, amount } | { number, issueDate, lines: [{ id, gross }] })` -> `Invoice`
  with `kind: "credit_note"`, negative lines, `creditedInvoiceNumber`. Spreads the refund with `tax.creditNoteSplit`.
  It does not know earlier credit notes: track what was credited yourself.
- `invoiceText(invoice, { locale? })` -> plain text for a mail body. `"de..."` gives German, anything else English.
- `epcQrPayload({ name, iban, bic?, amount, reference | text, version? })` -> the string for the SEPA credit transfer QR
  code (EPC069-12 "BCD"). Feed it to any QR encoder with error correction level M. Enforces name 70, reference 35, text
  140, IBAN check digits, amount 0.01 to 999,999,999.99, 331 bytes total, reference XOR text. `normaliseIban(iban)`.
- `EPC_MAX_PAYLOAD_BYTES`, `isIsoDate`, types `Invoice`, `InvoiceLine`, `InvoiceRate`, `InvoiceIssue`, `Party`,
  `LineInput`, `DeliveryDate`, `BuildInvoiceInput`, `CreditNoteInput`, `EpcQrInput`.

## Sources (read for this module)

- UStG 1994 section 11 (Ausstellung von Rechnungen), RIS, current version: https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=Bundesnormen&Gesetzesnummer=10004873&Paragraf=11
  Full invoice: Abs 1 Z 3 lit a to i. Simplified invoice (Kleinbetragsrechnung, total up to EUR 400): Abs 6.
  Several rates: Abs 5. Credit notes (Gutschrift): Abs 7 and 8. Reverse charge: Abs 1a. Retention 7 years: Abs 2.
- EPC069-12 Quick Response Code, Guidelines to Enable the Data Capture for the Initiation of a SEPA Credit Transfer. Field
  limits implemented from version 2.1 (9 February 2012): https://www.europeanpaymentscouncil.eu/sites/default/files/KB/files/EPC069-12%20v2.1%20Quick%20Response%20Code%20-%20Guidelines%20to%20Enable%20the%20Data%20Capture%20for%20the%20Initiation%20of%20a%20SCT.pdf
  Current version (3.1) landing page: https://www.europeanpaymentscouncil.eu/document-library/guidance-documents/quick-response-code-guidelines-enable-data-capture-initiation
  (could not be opened automatically; compare the field table there before relying on newer rules).

## Error codes

`invoice_no_lines`, `invoice_bad_date`, `invoice_bad_quantity`, `invoice_duplicate_line_id`, `invoice_credit_line`,
`invoice_credit_empty`, `invoice_credit_of_credit`, `epc_invalid`, plus `money_not_cents`, `tax_bad_rate`,
`tax_credit_amount`.
