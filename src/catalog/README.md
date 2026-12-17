# catalog

Products with options (size, colour), one SKU and one price per variant, sale prices and price lists with validity,
availability windows and validation. Plain data in, plain data out; the result of `priceOf` goes straight into the
`cart` module. Prices are gross cents (`money`), VAT is a rate in basis points (`tax`). Times are epoch milliseconds.

```ts
import { variantsOf, priceOf } from "@franzai/shopkit/catalog";
import { addItem, emptyCart } from "@franzai/shopkit/cart";

const shirt = { slug: "linen-shirt", name: "Linen Shirt", price: 5990, rateBp: 2000, active: true,
  options: [{ name: "size", values: ["S", "M"] }] };
variantsOf(shirt).map((v) => v.sku); // ["LINEN-SHIRT-S", "LINEN-SHIRT-M"]
const cart = addItem(emptyCart(), priceOf(shirt, "LINEN-SHIRT-M", { now: Date.now() }));
```

## Exports

- `skuFor(slug, optionValues?)` - `skuFor("tee", ["M", "Red"])` is `"TEE-M-RED"`. Accents are folded, other characters
  become `-`. Throws `catalog_invalid_sku_part` for a part without letters or digits.
- `variantsOf(product)` - every combination of the options (first option changes slowest), each
  `{ id, sku, options, price, active }`. The id is the SKU. No options: one variant.
- `findVariant(product, variantId)` - the variant or `undefined`.
- `priceOf(product, variantId, { priceList?, now? })` - `{ id, sku, name, unitPrice, rateBp, basePrice, source }`; it
  fits the cart's `CartItemInput`. Order: variant price, replaced by the entry of the requested list, then lowered by
  a valid `"sale"` entry if cheaper. `source` is `"base"`, `"list"` or `"sale"`. Throws `catalog_variant_not_found`.
  It answers for products that are off sale too (for lists and old orders): check `isAvailable` before you sell.
- `isAvailable(product, { now?, variantId? })` - active, inside `availability`, and (with `variantId`) an existing,
  active variant. Never throws.
- `validateProduct(product)` / `validateCatalog(products)` - return the input or throw. The catalog version also checks
  SKUs across products.
- `SALE_LIST` - the list name `"sale"`.
- Types: `Product`, `Variant`, `OptionDef`, `PriceEntry`, `VariantOverride`, `Window`, `PriceOptions`, `PricedVariant`.

## Price entries

`{ list: "sale", price: 4990, from, until }` applies to everybody while `from <= now < until` (both optional).
Any other list name (`"trade"`) applies only when asked for. `sku` limits an entry to one variant and beats a
product-wide entry. Per-variant price or switch-off: `variantOverrides: { "LINEN-SHIRT-L": { price: 6490, active: false } }`.

## Error codes

`catalog_invalid_product`, `catalog_invalid_price`, `catalog_invalid_options`, `catalog_invalid_window`,
`catalog_duplicate_sku`, `catalog_unknown_sku`, `catalog_invalid_sku_part`, `catalog_variant_not_found` (404).
