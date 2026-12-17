# vouchers

Gift voucher / store credit logic as pure functions: state in, new state out, plus an event for your audit log.
Money is integer cents, `now` and `expiresAt` are epoch milliseconds. Import: `@franzai/shopkit/vouchers`.
Every operation returns `{ voucher, event }`: save `voucher`, append `event` to your log.

Event: `{ type, code, at, amount, balanceBefore, balanceAfter, note }`, type is `voucher.issued | redeemed | voided | refunded`.
Errors (KitError, status 409 unless noted): `voucher_void`, `voucher_expired`, `voucher_empty`, `insufficient_balance`,
`refund_exceeds_initial`, `invalid_amount` (400), `invalid_time` (400: a missing or broken clock or end date).

## issueVoucher({ amount, currency, now, code?, codeOptions?, expiresAt?, validityDays? })
```ts
const { voucher, event } = issueVoucher({ amount: 5000, currency: "EUR", now: Date.now(), validityDays: 365,
  codeOptions: { prefix: "GIFT" } });
```
Code is generated with `codes.randomCode` unless you pass `code` (check that it is free in your store first).

## redeem(voucher, amount, now, reference?)
Check `voucher.currency` against the order first. Partial redemption. At exactly 0 the status becomes `redeemed`. `redeem(v, 1200, now, "order 17")`.

## voidVoucher(voucher, now, reason?)
Cancels the voucher (balance 0; the lost balance is the event `amount`). Redeemed or already void vouchers are refused.

## refundToVoucher(voucher, amount, now, reference?)
Puts money back (store credit); never above `initial`; a used-up voucher becomes `active` again. Refused when void or expired.

## voucherSummary(voucher, now)
`{ code, status, initial, balance, used, currency, expiresAt, daysLeft, redeemable }` with expiry applied.

## effectiveStatus(voucher, now)
`"expired"` for an active voucher past `expiresAt`, otherwise the stored status.
The stored `status` is never changed to `expired` for you; derive it with `effectiveStatus` or `voucherSummary`.

## Saving vouchers safely
These functions are pure: they return the new voucher, they do not save it. Two redemptions at the same moment can both
start from the same balance. Save with a version check (for example `update` or `put` with `expectedVersion` from
`@franzai/shopkit/store`), so the second write fails with `store_conflict` and is retried on the new balance.
The same applies to magic-link tokens in `auth`: mark a token id as used in your store before you log the user in.
