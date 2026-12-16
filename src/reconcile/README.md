# reconcile

Compares what your payment provider says you received with what your shop thinks happened, and lists every
discrepancy with a severity and a suggested action. Provider-neutral: map your provider's payments to `PaymentRecord`
and your orders to `OrderRecord`. Amounts are integer cents, times unix seconds. Pure: same input, same findings.

```ts
import { reconcile } from "@franzai/shopkit/reconcile";
const findings = reconcile(payments, orders, refunds, {
  now: Math.floor(Date.now() / 1000), staleAfterSeconds: 86_400, bankTransferDueSeconds: 14 * 86_400,
});
for (const f of findings) console.log(f.severity, f.kind, f.action, f.detail);
```

## Exports
- `reconcile(payments, orders, refunds, options)` - returns `readonly Finding[]`, sorted by severity (high, medium,
  low) then key. Pass only orders whose payment falls inside the payment window plus all pending orders.
- `options.manualMethod` - `paymentMethod` of orders settled by hand (default `"bank_transfer"`); they are only
  reported when overdue, never matched with payments.
- Types: `PaymentRecord`, `OrderRecord`, `RefundRecord`, `Finding`, `FindingKind`, `Severity`, `SuggestedAction`,
  `ReconcileOptions`.

## Findings
| kind | severity | action |
|---|---|---|
| `paid_not_fulfilled` | high | `refulfil` (order pending) or `investigate` (expired/failed, other session) |
| `payment_without_order` | high | `investigate` |
| `order_paid_without_payment` | high | `investigate` |
| `amount_mismatch` | high | `investigate` |
| `double_payment` | high | `refund_duplicate` |
| `refund_mismatch` | medium | `investigate` |
| `overdue_bank_transfer` | medium | `remind_or_cancel` |
| `stale_pending` | low | `expire_order` |

`Finding.key` is stable across runs (`kind:orderId:paymentIds`): store it to alert only once per problem.
