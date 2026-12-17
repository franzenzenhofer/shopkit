# inventory

Stock per SKU with time-limited reservations. State in, `{ state, events }` out; stock never goes below zero and
reserved pieces cannot be sold twice. Keep the state in memory, a database row or a Durable Object, and run one change
at a time per state. Times are epoch milliseconds; every function takes `{ now }` (default `Date.now()`).

```ts
import { createInventory, reserve, commit } from "@franzai/shopkit/inventory";

let state = createInventory({ "TEE-M": 5 });
({ state } = reserve(state, { sku: "TEE-M", qty: 2, orderId: "o1", expiresAt: Date.now() + 15 * 60_000 }));
const paid = commit(state, "o1"); // paid.state.stock["TEE-M"] is 3, paid.events lists what happened
```

## Exports

- `createInventory({ sku: pieces })`, `emptyInventory()`.
- `available(state, sku, now?)` - shelf stock minus active reservations. Throws `inventory_unknown_sku`.
- `reserve(state, { sku, qty, orderId, expiresAt }, { now? })` - throws `out_of_stock` with `details.available` when
  short. Ended holds are swept first (their `expired` events come back too). One reservation per SKU and order;
  all reservations of one order end together, at the `expiresAt` of its first one.
- `commit(state, orderId, { now? })` - the order is paid: its pieces leave the shelf. Throws when the hold ran out.
- `release(state, orderId, { now? })` - the order is cancelled: its pieces are free again.
- `expireReservations(state, now?)` - drops ended holds, one `expired` event each. Run it from a cron if you like;
  `available` and `reserve` already ignore ended holds.
- `restock(state, { sku, qty, reason }, { now? })` - adds pieces (creates the SKU when new).
- `adjust(state, { sku, qty, reason }, { now? })` - signed correction; refused below zero or below what is reserved.
- Types: `InventoryState`, `InventoryChange`, `InventoryEvent` (`reserved`, `committed`, `released`, `expired`,
  `restocked`, `adjusted`), `Reservation`, `ReserveInput`, `StockInput`, `ClockOptions`.

## Error codes

`out_of_stock` (409, `details: { sku, requested, available }`), `inventory_unknown_sku` (404),
`inventory_invalid_quantity`, `inventory_invalid_expiry`, `inventory_invalid_time`, `inventory_duplicate_reservation` (409),
`inventory_no_reservation` (404), `inventory_reservation_expired` (409), `inventory_reason_required`.
