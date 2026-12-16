# tax

VAT maths on gross (VAT-inclusive) amounts in integer cents. Rates are basis points: 2000 = 20 %, 1000 = 10 %.
VAT is always `gross - net`, so `net + vat` equals `gross` exactly, per line and in every sum. Uses `money`.

```ts
import { splitGross, vatSummary, creditNoteSplit } from "@franzai/shopkit/tax";
```

## Exports

- `splitGross(gross, rateBp)` -> `{ gross, net, vat }`.
  `splitGross(12000, 2000)` -> `{ gross: 12000, net: 10000, vat: 2000 }`. Works for negative amounts (refunds).
- `splitGrossLines(lines)` - each line `{ gross, rateBp, ...anything }` gets `net` and `vat` added, other fields kept.
- `vatSummary(lines)` -> `{ rates: [{ rateBp, gross, net, vat }], totals: { gross, net, vat } }`, rates ascending.
  The table at the bottom of an invoice.
- `voucherVatRule("multi_purpose" | "single_purpose", rateBp)` -> `{ vatDueAtSale, saleRateBp, redemptionRateBp, note }`.
  Single-purpose: VAT at sale. Multi-purpose: no VAT at sale, VAT at redemption. `note` is a sentence for the invoice.
  This is a model of the rule, not tax advice: check your voucher type with your tax adviser.
- `creditNoteSplit(lines, amount)` - lines `{ id, remainingGross, rateBp }`; spreads a refund proportionally
  (largest remainder), never above a line's remaining gross, shares add up to `amount`, each share split at its own
  rate. `creditNoteSplit([{ id: "a", remainingGross: 1000, rateBp: 2000 }], 600)` -> one share, gross 600.
- `formatRate(rateBp, locale?)` -> `"20 %"`.
- `BP_BASE`, `MULTI_PURPOSE_NOTE`, `SINGLE_PURPOSE_NOTE`, types `VatSplit`, `GrossLine`, `TaxedLine`, `RateSummary`,
  `VatSummary`, `VoucherType`, `VoucherVatRule`, `CreditableLine`, `CreditShare`.

## Error codes

`tax_bad_rate`, `tax_bad_voucher_type`, `tax_credit_amount` (plus `money_not_cents` from `money`).
