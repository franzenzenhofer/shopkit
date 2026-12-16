# Examples

## terminal-checkout.ts

A headless end-to-end run, built for coding agents. It uses the live FranzPay play-money API (no real money, no
secrets, no mail sent, nothing stored) and prints each step:

1. a "(Test)" merchant and a "(Test)" buyer (`createTestMerchant`, `newTestBuyer`)
2. a cart with 2 items, totalled with the VAT split (`cartTotals`)
3. a promotion (`applyPromotion`)
4. an order id and the order state (`newId`, `transition`)
5. a checkout session (`createCheckoutSession`)
6. the buyer pays with the test card (`payWithTestCard`)
7. the payment is confirmed server-side, the order becomes `paid` (`confirmPayment`, `transition`)
8. a voucher is issued (`issueVoucher`)
9. a confirmation mail text is rendered and printed, not sent (`renderTemplate`)
10. invoice data is built and checked (`buildInvoice`, `checkInvoice`, `invoiceText`)

### Run it

The example imports the package by name (`@franzai/shopkit/<module>`), which resolves through the `exports` map to
`dist/`. So build once first:

```sh
npm ci
npm run build
node examples/terminal-checkout.ts   # Node 22+ strips the TypeScript types, no extra tool needed
```

FranzPay limits signups to about 40 per hour per IP address. The run needs two signups; on HTTP 429
(`franzpay_signup_limit`) wait an hour or run it from another network.

Secret keys are never printed in full (first 8 characters only).

### Sample output

Account ids are shortened here; keys are masked by the script itself.

```text
[1] Test merchant and test buyer created
    merchant (Test) Terminal Shop acct_5aNm..., secret key sk_fes_K...(masked)
    buyer    (Test) Buyer acct_gX8m..., card 9476 **** **** ****

[2] Cart built (2 items) and totalled with VAT split
    2 x Green tea 100 g: gross 17,80 FES = net 16,18 FES + VAT 1,62 FES (10 %)
    1 x Cast iron teapot: gross 49,00 FES = net 40,83 FES + VAT 8,17 FES (20 %)
    VAT table 10 %: net 16,18 FES, VAT 1,62 FES, gross 17,80 FES
    VAT table 20 %: net 40,83 FES, VAT 8,17 FES, gross 49,00 FES
    cart total: gross 66,80 FES = net 57,01 FES + VAT 9,79 FES

[3] Promotion WELCOME10 applied
    discount 6,68 FES, new total: gross 60,12 FES = net 51,31 FES + VAT 8,81 FES

[4] Order created
    id ord_TfAD0BFjumw7qdVy5ZLY, status awaiting_payment, total 60,12 FES

[5] Checkout session created
    id cs_3QJMri27Cs5ElG55gOwy, status open, unpaid, amount 60,12 FES

[6] Buyer paid with the test card
    payment_status paid

[7] Payment confirmed, order moved to paid
    session cs_3QJMri27Cs5ElG55gOwy paid, payment pi_1Fy6z390Bn2uLncvGhJ4
    order status paid

[8] Voucher issued
    code UNMM-KRRH-J7B3, value 25,00 FES, status active, event voucher.issued

[9] Confirmation mail rendered (not sent)
    | Hi Ana,
    | thank you for your order ord_TfAD0BFjumw7qdVy5ZLY. We received 60,12 FES (incl. 8,81 FES VAT).
    | Your voucher code: UNMM-KRRH-J7B3

[10] Invoice INV-2026-000001 built, 0 rule issues
    totals: gross 60,12 FES = net 51,31 FES + VAT 8,81 FES
    | Rechnung Nummer INV-2026-000001
    | Datum: 2026-12-16
    | Lieferung/Leistung: 2026-12-16
    | 
    | Von: Terminal Shop GmbH
    |   Example Street 1
    |   1010 Vienna
    |   Austria
    |   UID: ATU12345678
    | An: Ana Example
    |   Sample Road 2
    |   8010 Graz
    |   Austria
    | 
    | 1 x Green tea 100 g (2 pcs, after discount)  16,02 FES  10 %  = 16,02 FES
    | 1 x Cast iron teapot (1 pcs, after discount)  44,10 FES  20 %  = 44,10 FES
    | 
    | 10 %: Netto 14,56 FES, USt 1,46 FES, Brutto 16,02 FES
    | 20 %: Netto 36,75 FES, USt 7,35 FES, Brutto 44,10 FES
    | Gesamt: 60,12 FES

Done: the order is paid, the voucher issued, the mail rendered, the invoice built.
```

Notes: the invoice is in FES play money, so the script passes `vatTotalEur` (a non-EUR invoice must show the VAT in
EUR, UStG 11(1) Z 3 lit f); without it `checkInvoice` reports exactly that issue. The promotion changes the line
prices, so the checkout session and the invoice use one line per cart line with the discounted gross.
