# cart

An immutable shopping cart as plain data. Every function takes a cart and returns a new one. No storage and no
routes: keep the cart in a cookie, a database row or memory, and pass it back in. Prices are gross cents (`money`),
VAT comes from `tax`.

```ts
import { emptyCart, addItem, setQuantity, cartTotals } from "@franzai/shopkit/cart";

let cart = emptyCart();
cart = addItem(cart, { id: "tee", name: "T-Shirt", unitPrice: 2499, rateBp: 2000 }, 2, { maxQuantity: 20 });
cart = setQuantity(cart, "tee", 3);
cartTotals(cart).gross; // 7497
```

## Exports

- `emptyCart()` -> `{ lines: [] }`.
- `addItem(cart, item, quantity = 1, options?)` - `item` is `{ id, name, unitPrice, rateBp? }`. An item already in the
  cart gets its quantity increased (same price required).
- `setQuantity(cart, id, quantity, options?)` - 0 removes the line.
- `removeItem(cart, id)`.
- `validateCart(cart, options?)` - for a cart read back from outside; returns it or throws.
- `cartTotals(cart, { taxRateOf? })` -> `{ lines, count, gross, net, vat, byRate }`. Each line is `unitPrice * quantity`
  with the VAT split at its rate: `taxRateOf(line)` first, then `line.rateBp`, else 0. `byRate` is the VAT table.
- Options (`CartOptions`): `maxQuantity` (per line), `maxLines`. Both default to no limit; put YOUR rule here.
- Types: `Cart`, `CartLine`, `CartItemInput`, `CartOptions`, `TotalsOptions`, `TotalLine`, `CartTotals`.

## Error codes

`cart_invalid_item`, `cart_invalid_quantity`, `cart_quantity_limit`, `cart_too_many_lines`, `cart_line_missing`,
`cart_price_changed`, `cart_duplicate_line` (plus `money_not_cents` for a bad price).

`cartTotals(...).lines` has `id`, `gross` and `rateBp`, so it plugs straight into `promotions.applyPromotion`.
