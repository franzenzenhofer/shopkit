# orders

Order state machine with an explicit table of allowed transitions. Pure: `transition(order, event)` returns a new order.
Works on any object with `status`, `total` (cents) and `refunded` (cents); your extra fields are kept.
Import: `@franzai/shopkit/orders`.

Statuses: `pending, awaiting_payment, paid, fulfilled, cancelled, partially_refunded, refunded`.

| status | allowed events |
|---|---|
| pending | request_payment, pay, cancel |
| awaiting_payment | pay, cancel |
| paid | fulfil, refund |
| fulfilled | refund |
| partially_refunded | refund |
| cancelled, refunded | none (final) |

## transition(order, event) -> order
Events: `{type:"request_payment"} | {type:"pay"} | {type:"fulfil"} | {type:"cancel"} | {type:"refund", amount?}`.
A refund without `amount` refunds everything left. Partial refunds give `partially_refunded`, reaching `total` gives `refunded`.
```ts
let order = { id: "ord_1", status: "pending", total: 10000, refunded: 0 } as const;
const paid = transition(order, { type: "pay" });
const part = transition(transition(paid, { type: "fulfil" }), { type: "refund", amount: 2500 });
```
Errors: `illegal_order_transition` (409, `fix` lists the allowed events), `invalid_refund_amount` (400).

## canRefund(order), refundableAmount(order)
`refundableAmount` is `total - refunded` for paid, fulfilled and partially refunded orders, else 0.

## isFinal(status), allowedEvents(order), ALLOWED_EVENTS
Final = `cancelled` or `refunded`. `ALLOWED_EVENTS` is the table above as data.
