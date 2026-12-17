# cart

An immutable shopping cart as plain data. Every function takes a cart and returns a new one. No storage and no
routes: keep the cart on your server (`store`) or in the browser, and pass it back in. **A cart that was in the browser
(cookie, local storage, request body) can carry any price the visitor likes: always run it through `repriceCart`.** Prices are gross cents (`money`),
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
- `repriceCart(cart, itemOf, options?)` - for a cart that was in the browser: keeps ids and quantities, takes name, price
  and VAT rate from YOUR catalog, then validates. Unknown item = `cart_item_unknown`.
  `const safe = repriceCart(JSON.parse(cookie), (id) => catalog.get(id), { maxQuantity: 20 });`
- `validateCart(cart, options?)` - checks the shape of a cart (ids, quantities, limits), NOT whether its prices are yours.
- `cartTotals(cart, { taxRateOf? })` (throws for a negative or fractional price or quantity) -> `{ lines, count, gross, net, vat, byRate }`. Each line is `unitPrice * quantity`
  with the VAT split at its rate: `taxRateOf(line)` first, then `line.rateBp`, else 0. `byRate` is the VAT table.
- Options (`CartOptions`): `maxQuantity` (per line), `maxLines`. Both default to no limit; put YOUR rule here.
- Types: `Cart`, `CartLine`, `CartItemInput`, `CartOptions`, `TotalsOptions`, `TotalLine`, `CartTotals`.

## Error codes

`cart_invalid_item`, `cart_invalid_quantity`, `cart_quantity_limit`, `cart_too_many_lines`, `cart_line_missing`,
`cart_price_changed`, `cart_duplicate_line`, `cart_item_unknown` (plus `money_not_cents` for a bad price).

`cartTotals(...).lines` has `id`, `gross` and `rateBp`, so it plugs straight into `promotions.applyPromotion`.
