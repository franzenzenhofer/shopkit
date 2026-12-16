# bank-transfer

Pay-by-bank-transfer helpers: reference, instructions, exact amount matching, overdue check. Pure functions; the kit
never talks to a bank. Import: `@franzai/shopkit/bank-transfer`. Amounts are integer cents, times are milliseconds.

## transferReference(orderNumber)
```ts
transferReference("1042"); // "ORDER-1042"
```
Upper case letters, digits and dashes only, prefixed `ORDER-`. Empty input throws `transfer_reference_empty`.

## bankInstructions({ iban, bic, holder, amount, reference, dueDays, now? })
```ts
const i = bankInstructions({ iban, bic, holder: "My Shop", amount: 4500, reference: "ORDER-1042", dueDays: 14 });
// i.dueAt = now + 14 days (ms)
```
Non-integer or negative `amount` throws `transfer_bad_amount`.

## matchTransfer(expected, received)
```ts
matchTransfer(4500, 4000); // { matches: false, difference: -500 }
```
Exact comparison, no tolerance; `difference` = received - expected.

## isOverdue(dueAt, now?)
```ts
isOverdue(i.dueAt); // true once now > dueAt
```
