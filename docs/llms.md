# @franzai/shopkit: guide for coding agents

shopkit is a library of small, pure TypeScript functions for building an online shop. It does the parts that are easy
to get wrong (money in cents, VAT that adds up, readable codes, voucher balances, order states, payment confirmation,
webhook signatures, raw emails, retries, CSV exports, AI tools). It contains NO user interface, NO pages, NO
framework, NO database and NO shop flow: the shop, its look, its data model and its wording are yours to design.

## Install and import
- Install: `npm install --allow-remote=all https://github.com/franzenzenhofer/shopkit/releases/latest/download/shopkit.tgz`
  (npm 12 refuses URL installs without the flag: `EALLOWREMOTE`), or a local copy: `npm install ./shopkit.tgz`.
- ES modules only: the project needs `"type": "module"` in `package.json` (`npm pkg set type=module`).
- Import one module by subpath: `import { splitGross } from "@franzai/shopkit/tax";`
  or several as namespaces: `import { money, cart, franzpay } from "@franzai/shopkit";`
- Runs unchanged in Node 20+, Cloudflare Workers, Deno and the browser. Zero runtime dependencies.

## Rules the whole kit follows
- Money is always integer cents (`1250` = 12,50). Never use floats for money. Format only for display.
- Functions are pure: state in, new state out. Nothing is stored for you. You decide where carts, orders and vouchers
  live (memory, KV, D1, SQLite, a JSON file) and you save what the functions return.
- Anything with I/O is passed in: `fetch`, `now` (milliseconds unless a README says otherwise), `random`, a counter
  store. That keeps your tests real and your code portable.
- Errors are `KitError` with `code`, `message` and `fix` (`err.toJSON()` gives an API answer). Read the `fix`.

## Payments with FranzPay (play money, FES)
FranzPay (https://franzpay.franzai.com, docs https://franzpay.franzai.com/llms.txt) is a Stripe-shaped play-money
provider. The safe pattern, all in module `franzpay`:
1. `createCheckoutSession` with your line items, `successUrl`, `cancelUrl` and your order id as `clientReferenceId`.
2. Send the buyer to `session.url`.
3. When the buyer comes back, or a webhook arrives (`verifyWebhook`), call `confirmPayment` (it re-fetches the session
   with your secret key and checks paid, amount and reference). Only then mark the order paid. Never trust the redirect.

FranzPay limits that your checkout must respect: every line has `unit_amount` of at least 1 cent (an order discounted
to 0 needs no payment: mark it paid yourself, never open a session), at most 20 lines, line names up to 120 characters,
quantity 1 to 100, at most 1,000,000 cents in total. A discount lowers the line amounts you send, there is no discount field.
Put `{CHECKOUT_SESSION_ID}` into `successUrl`: FranzPay fills in the session id for `confirmPayment`.

## How to use this guide
Each section below is one module: what it is for, every export, short examples. Compose them in your own code.

---

## Module `money` (import from `@franzai/shopkit/money`)

## money

Money as integer cents. 12.50 is `1250`. Never store or add money as a float. The currency is only a label for
formatting and parsing; nothing here knows about euros or any other currency. Errors are `KitError`s with a code.

```ts
import { formatMoney, parseMoney, allocate } from "@franzai/shopkit/money";
```

### Exports

- `type Cents` - alias of `number`: a whole number of cents.
- `isCents(value, { min?, max? })` - type guard: safe integer, default range 0..MAX_SAFE_INTEGER.
  `isCents(12.5)` is false, `isCents(-5, { min: -10 })` is true.
- `assertCents(value, label, range?)` - returns the value or throws `money_not_cents` naming `label`.
- `toCents(12.5)` -> `1250`; `fromCents(1250)` -> `12.5` (display maths only).
- `scaleRound(value, numerator, denominator)` - exact `value * n / d`, rounded half away from zero (BigInt inside).
  `scaleRound(5, 1, 2)` -> `3`.
- `percentOf(cents, percent)` - `percentOf(1050, 20)` -> `210`; percent may have 2 decimals (`7.25`).
  `percentOfBp(cents, bp)` takes basis points (`2000` = 20 %).
- `addAll(values)` - sum; throws on any non-integer. `addAll([100, 250])` -> `350`.
- `allocate(total, weights)` - splits a total so the parts add up exactly (largest remainder, earlier index wins ties).
  `allocate(100, [1, 1, 1])` -> `[34, 33, 33]`. Weights are whole numbers, sum above 0.
- `formatMoney(cents, { locale?, currency? })` - default locale `de-AT`, default label `EUR`; label goes after the
  number, `""` omits it. `formatMoney(250000, { locale: "en-US", currency: "FES" })` -> `"2,500.00 FES"`.
- `parseMoney(text, { currency?, allowNegative? })` - strict text to cents. Accepts `"12,50"`, `"12.50"`,
  `"1.234,56"`, `"1,234.56"`, `"12"`. Throws `money_parse` for letters, 3 decimals, a trailing separator and the
  ambiguous `"1.234"` (thousands or decimals?).
  `parseMoney("12,50 FES", { currency: "FES" })` -> `1250`.
- `DEFAULT_LOCALE`, `DEFAULT_CURRENCY` - the defaults above.

### Error codes

`money_not_cents`, `money_bad_scale`, `money_bad_percent`, `money_bad_weights`, `money_parse`.

---

## Module `tax` (import from `@franzai/shopkit/tax`)

## tax

VAT maths on gross (VAT-inclusive) amounts in integer cents. Rates are basis points: 2000 = 20 %, 1000 = 10 %.
VAT is always `gross - net`, so `net + vat` equals `gross` exactly, per line and in every sum. Uses `money`.

```ts
import { splitGross, vatSummary, creditNoteSplit } from "@franzai/shopkit/tax";
```

### Exports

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

### Error codes

`tax_bad_rate`, `tax_bad_voucher_type`, `tax_credit_amount` (plus `money_not_cents` from `money`).

---

## Module `cart` (import from `@franzai/shopkit/cart`)

## cart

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

### Exports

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

### Error codes

`cart_invalid_item`, `cart_invalid_quantity`, `cart_quantity_limit`, `cart_too_many_lines`, `cart_line_missing`,
`cart_price_changed`, `cart_duplicate_line`, `cart_item_unknown` (plus `money_not_cents` for a bad price).

`cartTotals(...).lines` has `id`, `gross` and `rateBp`, so it plugs straight into `promotions.applyPromotion`.

---

## Module `catalog` (import from `@franzai/shopkit/catalog`)

## catalog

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

### Exports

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

### Price entries

`{ list: "sale", price: 4990, from, until }` applies to everybody while `from <= now < until` (both optional).
Any other list name (`"trade"`) applies only when asked for. `sku` limits an entry to one variant and beats a
product-wide entry. Per-variant price or switch-off: `variantOverrides: { "LINEN-SHIRT-L": { price: 6490, active: false } }`.

### Error codes

`catalog_invalid_product`, `catalog_invalid_price`, `catalog_invalid_options`, `catalog_invalid_window`,
`catalog_duplicate_sku`, `catalog_unknown_sku`, `catalog_invalid_sku_part`, `catalog_variant_not_found` (404).

---

## Module `inventory` (import from `@franzai/shopkit/inventory`)

## inventory

Stock per SKU with time-limited reservations. State in, `{ state, events }` out; stock never goes below zero and
reserved pieces cannot be sold twice. Keep the state in memory, a database row or a Durable Object, and run one change
at a time per state. Times are epoch milliseconds; every function takes `{ now }` (default `Date.now()`).

```ts
import { createInventory, reserve, commit } from "@franzai/shopkit/inventory";

let state = createInventory({ "TEE-M": 5 });
({ state } = reserve(state, { sku: "TEE-M", qty: 2, orderId: "o1", expiresAt: Date.now() + 15 * 60_000 }));
const paid = commit(state, "o1"); // paid.state.stock["TEE-M"] is 3, paid.events lists what happened
```

### Exports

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

### Error codes

`out_of_stock` (409, `details: { sku, requested, available }`), `inventory_unknown_sku` (404),
`inventory_invalid_quantity`, `inventory_invalid_expiry`, `inventory_invalid_time`, `inventory_duplicate_reservation` (409),
`inventory_no_reservation` (404), `inventory_reservation_expired` (409), `inventory_reason_required`.

---

## Module `search` (import from `@franzai/shopkit/search`)

## search

Text search over plain objects, with no index and no storage: it works on the array you pass in. Handles German
umlauts, prefixes and one typo, plus filters, sorting and cursor pagination.

```ts
import { searchProducts, filterItems, sortItems, paginate } from "@franzai/shopkit/search";

const hits = searchProducts(items, "müller hemd", { fields: ["name", "tags"], weights: { name: 3 }, limit: 50 });
const cheap = filterItems(hits.map((h) => h.item), [{ field: "price", range: { max: 6000 } }]);
const page = paginate(sortItems(cheap, [{ field: "price" }]), { limit: 20 }); // page.nextCursor for the next one
```

### Exports

- `normalizeText(text, { transliterate? })` - lower case, `ß` to `ss`, accents removed: `"Müller Café"` is
  `"muller cafe"`; with `transliterate` it is `"mueller cafe"`.
- `tokenize(text)` - normalized words (letters and digits). `textForms(text)` - both spellings.
- `editDistance(a, b)` - Damerau-Levenshtein (insert, delete, change, swap neighbours).
- `searchProducts(items, query, { fields, weights?, limit? })` -> `[{ item, score }]`, best first. Every query word
  must match: exact word 3 points, prefix 2, one typo 1 (query words of 5+ letters only). Points times field weight.
  Both umlaut spellings match each other (`mueller` finds `Müller`). Fields may be paths (`"brand.name"`) and lists.
- `filterItems(items, filters)` - `{ field, equals }`, `{ field, in: [...] }`, `{ field, range: { min?, max? } }`
  (inclusive), all must hold; a list field matches when any element does.
- `sortItems(items, [{ field, direction? }], { locale? })` - stable, new array, text by locale (default `de-AT`),
  missing values last.
- `paginate(items, { cursor?, limit, keyOf? })` -> `{ items, nextCursor?, total }`. The cursor is base64url of an
  offset; with `keyOf` it holds the last item's key, so it survives items being added or removed. `limit` 1 to 500.
- Constants `SCORE_EXACT`, `SCORE_PREFIX`, `SCORE_TYPO`, `MIN_TYPO_LENGTH`, `MAX_PAGE_SIZE`.
- Types: `SearchOptions`, `SearchHit`, `Filter`, `SortKey`, `Page`, `PageOptions`, `NormalizeOptions`.

### Error codes

`search_empty_query`, `search_no_fields`, `search_no_sort_key`, `search_invalid_limit`, `search_invalid_cursor`.

---

## Module `promotions` (import from `@franzai/shopkit/promotions`)

## promotions

Promotion codes as plain data: percent or fixed amount, a validity window, a minimum order, use limits. You store
the promotion and count its redemptions yourself; this module decides if a code works and what it takes off, per line.
The clock and the use counts come in as parameters. Money is integer cents (`money`), VAT is recomputed with `tax`.

```ts
import { applyPromotion, normalizeCode } from "@franzai/shopkit/promotions";
import { cartTotals } from "@franzai/shopkit/cart";

const promo = { code: "SAVE10", kind: "percent", value: 10, validTo: Date.UTC(2027, 0, 1) } as const;
const result = applyPromotion(cartTotals(cart), promo, { now: Date.now(), usage: { totalUses: 12 } });
if (result.ok) result.discount; else result.message; // "This promo code has expired."
```

### Exports

- `normalizeCode(code)` - trim + upper-case. `normalizeCode("  save10 ")` -> `"SAVE10"`. Look codes up by this.
- `validatePromotion(promotion, orderGross, { now, usage? })` -> `{ ok: true }` or `{ ok: false, reason, message }`.
  Order of checks: active, not started, expired, max uses, per-customer limit, minimum order.
- `applyPromotion({ lines }, promotion, { now, usage? })` - `lines` are `{ id, gross, rateBp }` (what
  `cartTotals(cart).lines` gives). Returns `{ ok: true, discount, gross, net, vat, lines }` where each line has
  `discount`, reduced `gross` (never below 0), recomputed `net` and `vat`; or the refusal.
  Percent is of the eligible gross, a fixed amount is capped at it; the discount is spread over eligible lines by
  gross (largest remainder, shares add up exactly).
- `refusalMessage(reason)` - customer-safe sentence for a `RefusalReason`
  (`inactive`, `not_started`, `expired`, `min_order`, `max_uses`, `customer_limit`, `no_eligible_items`).
- Types: `Promotion`, `PromotionLine`, `PromotionUsage`, `PromotionContext`, `Validation`, `DiscountedLine`,
  `PromotionResult`, `RefusalReason`.

`Promotion` fields: `code`, `kind` ("percent" | "fixed"), `value` (percent 0..100 or cents), and optional `active`
(default true), `minOrder` (cents), `validFrom` / `validTo` (same unit as `now`, inclusive, `null` = open),
`maxUses`, `perCustomerLimit` (`null` = unlimited; each needs its count in `usage`), `lineIds` (empty = all lines).

A refusal (expired, used up) is a normal answer and is returned, not thrown. A broken promotion definition
(percent 150, fractional cents, a date that is not a number) throws `promo_bad_definition`. A promotion with a use limit but
no count in `usage` throws `promo_usage_missing`. Count the use in the same step that creates the order (a store with
versions), otherwise two orders at the same moment both get the last use.

---

## Module `codes` (import from `@franzai/shopkit/codes`)

## codes

Readable voucher/gift codes, prefixed ids, document numbers and a gap-free counter. Import: `@franzai/shopkit/codes`.
Randomness and storage are passed in; the defaults use `crypto.getRandomValues`.

### randomCode(options?) -> string
Code from a readable alphabet (`READABLE_ALPHABET`: no 0 O 1 I L). Options: `alphabet`, `groups` (3), `groupSize` (4),
`prefix`, `checksum`, `random`. With `checksum: true` the last character is a check character.
```ts
randomCode({ prefix: "GIFT" });                  // "GIFT-7KQ2-M9XA-D4TR"
randomCode({ groups: 2, groupSize: 5, checksum: true });
```

### normaliseCode(input) -> string
Upper case, no spaces, dashes, dots or underscores: `normaliseCode(" gift 7kq2-m9xa ")` is `"GIFT7KQ2M9XA"`.

### parseCode(input, options?) -> string | undefined
Canonical dashed code, or `undefined` when length, prefix, alphabet or checksum do not fit. Use the same options as when
generating. `parseCode("gift 7kq2 m9xa d4tr", { prefix: "GIFT" })` gives `"GIFT-7KQ2-M9XA-D4TR"`.

### verifyCode(input, options?) -> boolean
`parseCode(...) !== undefined`. A checksum catches every single mistyped character.

### checkCharacter(payload, alphabet?) -> string
The check character that `randomCode({ checksum: true })` appends. Throws `invalid_code_character` for foreign characters.

### randomChars(alphabet, length, random?) -> string
Unbiased random characters. Throws `invalid_alphabet` or `random_source_unusable`.

### newId(prefix, random?, length = 20) -> string
`newId("ord")` gives `"ord_V1StGXR8Z5jdHi6BmyTq"`. Prefix: lower case letters and digits.

### formatNumber(prefix, year, n, width = 6) -> string
`formatNumber("INV", 2026, 1)` gives `"INV-2026-000001"`.

### nextNumber(store, key) -> Promise<number>
Gap-free counter: 1, 2, 3 ... `store` is `{ get(key), set(key, value) }`, sync or async (Map, KV, Durable Object, SQL).
The value is stored before it is returned, so a failed `set` burns no number. The store must serialise calls
(Durable Object, SQL transaction); two parallel calls on a plain KV can read the same value.
```ts
const map = new Map<string, number>();
const store = { get: (k: string) => map.get(k), set: (k: string, v: number) => { map.set(k, v); } };
formatNumber("INV", 2026, await nextNumber(store, "invoice-2026")); // "INV-2026-000001"
```

Also exported: `BASE62_ALPHABET`, `cryptoRandom`, types `CodeOptions`, `RandomBytes`, `CounterStore`.

---

## Module `vouchers` (import from `@franzai/shopkit/vouchers`)

## vouchers

Gift voucher / store credit logic as pure functions: state in, new state out, plus an event for your audit log.
Money is integer cents, `now` and `expiresAt` are epoch milliseconds. Import: `@franzai/shopkit/vouchers`.
Every operation returns `{ voucher, event }`: save `voucher`, append `event` to your log.

Event: `{ type, code, at, amount, balanceBefore, balanceAfter, note }`, type is `voucher.issued | redeemed | voided | refunded`.
Errors (KitError, status 409 unless noted): `voucher_void`, `voucher_expired`, `voucher_empty`, `insufficient_balance`,
`refund_exceeds_initial`, `invalid_amount` (400), `invalid_time` (400: a missing or broken clock or end date).

### issueVoucher({ amount, currency, now, code?, codeOptions?, expiresAt?, validityDays? })
```ts
const { voucher, event } = issueVoucher({ amount: 5000, currency: "EUR", now: Date.now(), validityDays: 365,
  codeOptions: { prefix: "GIFT" } });
```
Code is generated with `codes.randomCode` unless you pass `code` (check that it is free in your store first).

### redeem(voucher, amount, now, reference?)
Check `voucher.currency` against the order first. Partial redemption. At exactly 0 the status becomes `redeemed`. `redeem(v, 1200, now, "order 17")`.

### voidVoucher(voucher, now, reason?)
Cancels the voucher (balance 0; the lost balance is the event `amount`). Redeemed or already void vouchers are refused.

### refundToVoucher(voucher, amount, now, reference?)
Puts money back (store credit); never above `initial`; a used-up voucher becomes `active` again. Refused when void or expired.

### voucherSummary(voucher, now)
`{ code, status, initial, balance, used, currency, expiresAt, daysLeft, redeemable }` with expiry applied.

### effectiveStatus(voucher, now)
`"expired"` for an active voucher past `expiresAt`, otherwise the stored status.
The stored `status` is never changed to `expired` for you; derive it with `effectiveStatus` or `voucherSummary`.

### Saving vouchers safely
These functions are pure: they return the new voucher, they do not save it. Two redemptions at the same moment can both
start from the same balance. Save with a version check (for example `update` or `put` with `expectedVersion` from
`@franzai/shopkit/store`), so the second write fails with `store_conflict` and is retried on the new balance.
The same applies to magic-link tokens in `auth`: mark a token id as used in your store before you log the user in.

---

## Module `orders` (import from `@franzai/shopkit/orders`)

## orders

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

### transition(order, event) -> order
Events: `{type:"request_payment"} | {type:"pay"} | {type:"fulfil"} | {type:"cancel"} | {type:"refund", amount?}`.
A refund without `amount` refunds everything left. Partial refunds give `partially_refunded`, reaching `total` gives `refunded`.
```ts
let order = { id: "ord_1", status: "pending", total: 10000, refunded: 0 } as const;
const paid = transition(order, { type: "pay" });
const part = transition(transition(paid, { type: "fulfil" }), { type: "refund", amount: 2500 });
```
Errors: `illegal_order_transition` (409, `fix` lists the allowed events), `invalid_refund_amount` (400).

### canRefund(order), refundableAmount(order)
`refundableAmount` is `total - refunded` for paid, fulfilled and partially refunded orders, else 0.

### isFinal(status), allowedEvents(order), ALLOWED_EVENTS
Final = `cancelled` or `refunded`. `ALLOWED_EVENTS` is the table above as data.

---

## Module `checkout` (import from `@franzai/shopkit/checkout`)

## checkout

Validators for checkout form fields. They never throw on bad user input: every validator returns
`{ ok: true, value }` with the normalized value or `{ ok: false, error: { code, message, fix } }`. Show `error.fix` to
the customer or feed it to a coding agent. No UI, no form library.

```ts
import { validateEmail, validatePhone, validateIban, validateCheckout } from "@franzai/shopkit/checkout";
```

### Exports

- `validateEmail(input)` - trims, lowercases. `validateEmail(" Jane@Example.COM ")` -> `{ ok: true, value: "jane@example.com" }`.
  Code `checkout_email_invalid`.
- `validatePhone(input, { defaultCountry?, callingCodes? })` - to E.164, default country `AT`.
  `validatePhone("0664 1234567")` -> `"+436641234567"`; also `"+43 (0)664 ..."`, `"0043 ..."`. Format only. `CALLING_CODES`
  holds the EU countries, CH, LI, GB, US, CA. Code `checkout_phone_invalid`.
- `validatePostcode(input, { country })` - AT (4 digits), DE (5), CH (4). Strips spaces and a `AT-` prefix.
  Codes `checkout_postcode_invalid`, `checkout_postcode_country_unsupported`.
- `validateIban(input)` - removes spaces, uppercases, checks country, registry length, structure (AT, DE, CH, LI, FR, GB,
  NL, IT, ES, BE) and ISO 7064 mod 97. `validateIban("AT61 1904 3002 3457 3201")` -> `"AT611904300234573201"`.
  `formatIban(compact)` groups by 4; `ibanChecksumOk(compact)`, `IBAN_LENGTHS`. Code `checkout_iban_invalid`.
- `validateBic(input)` - 8 or 11 characters, uppercased. `validateBic("gibaatwwxxx")` -> `"GIBAATWWXXX"`.
- `validateVatId(input, { country? })` - EU VAT id **format only** (no VIES call, does not prove registration).
  `validateVatId("atu 1234.5678")` -> `"ATU12345678"`. Greece is `EL` (`GR` is converted). `VAT_PATTERNS` is the table.
  Codes `checkout_vat_invalid`, `checkout_vat_country_unknown`, `checkout_vat_country_mismatch`.
- `validateAddress(input, { allowedCountries? })` - `name, line1, postcode, city, country` required, `company`, `line2`
  optional. Collects all problems in `error.fields`. The postcode is checked by pattern for AT, DE, CH.
- `validateCheckout(form, rules)` - runs a rule per field over any form shape. Names may be dotted paths
  (`"address.postcode"`). A rule is a validator `(value, form) => Validation` or `{ check, required?: boolean }`
  (`required` defaults to true). Ok: normalized values in the same nested shape. Error: `error.fields` maps each field to
  its `{ code, message, fix }`.
  ```ts
  const result = validateCheckout(form, {
    email: validateEmail,
    phone: { check: (v) => validatePhone(v), required: false },
    "address.postcode": (v, f) => validatePostcode(v, { country: String(getPath(f, "address.country")) }),
  });
  ```
- `getPath(form, "a.b")`, `setPath(obj, "a.b", value)` - the path helpers used by `validateCheckout`.
- `valid(value)`, `invalid(code, message, fix)`, types `Validation<T>`, `FieldError`, `FormError` - to write your own validators.

### Sources

- IBAN lengths and the example IBANs in the tests (AT611904300234573201, DE89370400440532013000, CH9300762011623852957,
  GB82WEST12345698765432, FR1420041010050500013M02606, NL91ABNA0417164300, IT60X0542811101000000123456,
  ES9121000418450200051332, BE68539007547034, LI21088100002324013AA) come from the SWIFT IBAN registry,
  https://www.swift.com/standards/data-standards/iban-international-bank-account-number. The registry file itself was not
  fetched in this build; the lengths and BBAN structures of ten countries were read from the table at
  https://en.wikipedia.org/wiki/International_Bank_Account_Number, and every example above passes the mod 97 test and the
  length and structure check in `test/checkout.test.ts`.
- EU VAT id formats: https://en.wikipedia.org/wiki/VAT_identification_number (formats per member state, read for this
  module) and the official VIES service, https://ec.europa.eu/taxation_customs/vies/ (use it to check that a number is
  actually registered; this module does not). Some per-country details (Belgium leading 0 or 1, Ireland letter ranges,
  Spain letter or digit positions, Northern Ireland `XI`) are from common published format tables, not from the pages above.
- E.164 limit of 15 digits: ITU-T Recommendation E.164, https://www.itu.int/rec/T-REC-E.164.

---

## Module `franzpay` (import from `@franzai/shopkit/franzpay`)

## franzpay

Typed client for FranzPay (Stripe-shaped play money, FES), webhook signature check and the "never trust the redirect"
confirmation. Import: `@franzai/shopkit/franzpay`. Amounts are integer cents. All failures are `KitError`
(`franzpay_<code>` for API errors with FranzPay's `message` and `fix`, status = HTTP status).

### createFranzPay({ secretKey, apiBase?, fetch? })
```ts
const fp = createFranzPay({ secretKey: process.env.FRANZPAY_SECRET_KEY! });
```
Defaults: `apiBase` `https://franzpay.franzai.com/v1`, `fetch` globalThis.fetch. A `pk_` key throws `franzpay_bad_key`,
an `apiBase` that is not https (except localhost) `franzpay_bad_api_base`.

- `fp.createCheckoutSession({ lineItems, successUrl, cancelUrl, clientReferenceId, metadata?, idempotencyKey? })`
  -> session with `id`, `url` (send the customer there), `amount_total`. Line item: `{ name, unit_amount, quantity }`.
  Use a stable `idempotencyKey` per order so a retry returns the same session.
- `fp.getCheckoutSession(id)` -> session (`payment_status`, `payment`, `client_reference_id`).
- `isPaid(session)` -> true only when `payment_status === "paid"`.
- `fp.createRefund({ payment, amount?, reason?, idempotencyKey? })` -> refund. `payment` is `session.payment` (`pi_...`).
  Without the `amount` key everything left is refunded; a key with a broken value throws `franzpay_bad_amount`.
- `fp.listEvents({ after?, limit?, type? })` -> `{ data, has_more }`. With `after` oldest first (poll loop: store the
  last id as cursor after fulfilling); without, newest first.
- `fp.listPayments({ startingAfter?, limit? })` -> `{ data, has_more }`, newest first.

### Setup and testing: test accounts, webhook, test buyer
FranzPay signup needs no human. These helpers (runtime-neutral, `fetch` and `apiBase` injectable) create everything a
test or a workshop seat needs. **FranzPay limits signups to about 40 per hour per IP address** (`franzpay_signup_limit`,
HTTP 429): create one merchant and one buyer per test file, never one per test. In a terminal use `npx shopkit
franzpay-setup` (see `cli/README.md`), which writes the same values to `.env`.
```ts
const merchant = await createTestMerchant({ name: "My Shop" });       // "(Test) My Shop": secretKey, publishableKey, accountId
const { secret } = await createWebhookEndpoint(merchant, { url: "https://example.com/hook", events: ["checkout.session.completed"] });
const buyer = await newTestBuyer();                                  // buyer.card = { number, exp_month, exp_year, cvc }
const fp = createFranzPay({ secretKey: merchant.secretKey });
const session = await fp.createCheckoutSession({ ... });
await payWithTestCard({ sessionId: session.id, card: buyer.card });  // pay_with_card; then confirmPayment(...)
```
- `createTestMerchant({ name, apiBase?, fetch? })` -> `{ accountId, secretKey, publishableKey, name }`. Keys are shown once.
- `newTestBuyer({ apiBase?, fetch? })` -> same fields plus `card` (FES play card, number starts 9476).
- `createWebhookEndpoint(merchantOrSecretKey, { url, events, apiBase?, fetch? })` -> `{ id, secret }` (`whsec_...`, for `verifyWebhook`).
- `payWithTestCard({ sessionId, card, apiBase?, fetch? })` -> the paid session (`payment_status: "paid"`). Needs no key.
All fail with `KitError` (`franzpay_<code>`, with FranzPay's `fix`).

### verifyWebhook({ payload, header, secret, toleranceSeconds = 300, now? })
```ts
const event = await verifyWebhook({ payload: rawBody, header: req.headers.get("franzpay-signature"), secret: whsec });
```
`payload` must be the exact raw body. HMAC-SHA256 of `"t.body"`, compared in constant time; `now` in milliseconds.
Returns the parsed event or throws `webhook_signature_missing | _malformed | _invalid | webhook_too_old | webhook_body_invalid`.
`signWebhook(secret, payload, unixSeconds)` builds a valid header (tests, local simulation).

### confirmPayment(client, sessionId, { amount, reference })
```ts
const session = await confirmPayment(fp, event.data.object.id, { amount: order.totalCents, reference: order.id });
```
Re-fetches the session with your secret key and checks paid + amount + reference. Throws `payment_not_paid`,
`payment_amount_mismatch`, `payment_reference_mismatch`, `payment_session_mismatch`, and `payment_expected_invalid` when your
amount or reference is missing. Call it from webhook, poller and thank-you page alike; make
your own fulfilment idempotent (it is safe to call repeatedly).

---

## Module `bank-transfer` (import from `@franzai/shopkit/bank-transfer`)

## bank-transfer

Pay-by-bank-transfer helpers: reference, instructions, exact amount matching, overdue check. Pure functions; the kit
never talks to a bank. Import: `@franzai/shopkit/bank-transfer`. Amounts are integer cents, times are milliseconds.

### transferReference(orderNumber)
```ts
transferReference("1042"); // "ORDER-1042"
```
Upper case letters, digits and dashes only, prefixed `ORDER-`. Empty input throws `transfer_reference_empty`.

### bankInstructions({ iban, bic, holder, amount, reference, dueDays, now? })
```ts
const i = bankInstructions({ iban, bic, holder: "My Shop", amount: 4500, reference: "ORDER-1042", dueDays: 14 });
// i.dueAt = now + 14 days (ms)
```
Non-integer or negative `amount` throws `transfer_bad_amount`.

### matchTransfer(expected, received)
```ts
matchTransfer(4500, 4000); // { matches: false, difference: -500 }
```
Exact comparison, no tolerance; `difference` = received - expected.

### isOverdue(dueAt, now?)
```ts
isOverdue(i.dueAt); // true once now > dueAt
```

---

## Module `invoices` (import from `@franzai/shopkit/invoices`)

## invoices

Invoice DATA (no rendering) for Austrian shops: lines with net/VAT/gross, totals per VAT rate, a legal completeness
check, credit notes, a plain-text rendering for mails and the SEPA payment QR payload. Uses `money`, `tax`.
Not tax advice: have your tax adviser confirm your invoice content.

```ts
import { buildInvoice, checkInvoice, buildCreditNote, invoiceText, epcQrPayload } from "@franzai/shopkit/invoices";
```

### Exports

- `buildInvoice({ seller, buyer?, lines, issueDate, deliveryDate, number, currency, reverseCharge?, vatTotalEur?, notes? })`
  -> `Invoice`. Lines are `{ description, quantity, unitGross, rateBp, id?, exemptionNote? }` with VAT-INCLUSIVE unit
  prices in cents. Dates are `"YYYY-MM-DD"`; `deliveryDate` may be `{ from, to }`. Each line gets `net`, `vat`, `gross`;
  the invoice gets `rates` (per VAT rate) and `totals`.
  `buildInvoice({ ..., lines: [{ description: "Tea", quantity: 2, unitGross: 5990, rateBp: 2000 }] }).totals.gross` -> `11980`.
- `checkInvoice(invoice)` -> `InvoiceIssue[]` (`{ field, rule, message }`), empty when nothing is missing. Applies the full
  invoice rules (section 11(1)) or, up to EUR 400 gross in EUR or for the small business exemption, the simplified
  invoice rules (section 11(6)). It checks: seller and buyer name and address, buyer UID above EUR 10,000 for business
  buyers, quantity and description, delivery date or period, exemption note on 0 % lines, VAT in EUR for other
  currencies, issue date, consecutive number, seller UID, reverse charge buyer UID.
  `checkInvoice(inv).map((i) => i.field)` -> `["seller.vatId"]`.
- `invoiceRuleSet(invoice)` -> `"small" | "full"`; `SMALL_INVOICE_LIMIT_CENTS` (40000), `BUYER_VAT_ID_LIMIT_CENTS` (1000000).
- `buildCreditNote(invoice, { number, issueDate, amount } | { number, issueDate, lines: [{ id, gross }] })` -> `Invoice`
  with `kind: "credit_note"`, negative lines, `creditedInvoiceNumber`. Spreads the refund with `tax.creditNoteSplit`.
  It does not know earlier credit notes: track what was credited yourself.
- `invoiceText(invoice, { locale? })` -> plain text for a mail body. `"de..."` gives German, anything else English.
- `epcQrPayload({ name, iban, bic?, amount, reference | text, version? })` -> the string for the SEPA credit transfer QR
  code (EPC069-12 "BCD"). Feed it to any QR encoder with error correction level M. Enforces name 70, reference 35, text
  140, IBAN check digits, amount 0.01 to 999,999,999.99, 331 bytes total, reference XOR text. `normaliseIban(iban)`.
- `EPC_MAX_PAYLOAD_BYTES`, `isIsoDate`, types `Invoice`, `InvoiceLine`, `InvoiceRate`, `InvoiceIssue`, `Party`,
  `LineInput`, `DeliveryDate`, `BuildInvoiceInput`, `CreditNoteInput`, `EpcQrInput`.

### Sources (read for this module)

- UStG 1994 section 11 (Ausstellung von Rechnungen), RIS, current version: https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=Bundesnormen&Gesetzesnummer=10004873&Paragraf=11
  Full invoice: Abs 1 Z 3 lit a to i. Simplified invoice (Kleinbetragsrechnung, total up to EUR 400): Abs 6.
  Several rates: Abs 5. Credit notes (Gutschrift): Abs 7 and 8. Reverse charge: Abs 1a. Retention 7 years: Abs 2.
- EPC069-12 Quick Response Code, Guidelines to Enable the Data Capture for the Initiation of a SEPA Credit Transfer. Field
  limits implemented from version 2.1 (9 February 2012): https://www.europeanpaymentscouncil.eu/sites/default/files/KB/files/EPC069-12%20v2.1%20Quick%20Response%20Code%20-%20Guidelines%20to%20Enable%20the%20Data%20Capture%20for%20the%20Initiation%20of%20a%20SCT.pdf
  Current version (3.1) landing page: https://www.europeanpaymentscouncil.eu/document-library/guidance-documents/quick-response-code-guidelines-enable-data-capture-initiation
  (could not be opened automatically; compare the field table there before relying on newer rules).

### Error codes

`invoice_no_lines`, `invoice_bad_date`, `invoice_bad_quantity`, `invoice_duplicate_line_id`, `invoice_credit_line`,
`invoice_credit_empty`, `invoice_credit_of_credit`, `epc_invalid`, plus `money_not_cents`, `tax_bad_rate`,
`tax_credit_amount`.

---

## Module `shipping` (import from `@franzai/shopkit/shipping`)

## shipping

Shipping zones as data, rate rules by weight and order value, a free-shipping threshold, delivery windows and
business-day maths with Austrian public holidays. No carrier APIs, no labels. Money is integer cents; errors are
`KitError`s with a code and a fix.

```ts
import { quoteShipping, addBusinessDays, austrianHolidayDates } from "@franzai/shopkit/shipping";
```

### Exports

- `EU_COUNTRIES` - the 27 EU member states as ISO alpha-2 codes (Greece is `GR`). `isEuCountry("fr")` -> `true`.
- `zones` - the zone table as plain data: `AT`, `DE`, `CH`, `EU` (EU without AT and DE), `WORLD` (`countries: "*"`).
  Copy and edit it, or pass your own table as `zones` to `zoneOf` / `quoteShipping`. First zone naming the country wins.
- `zoneOf(country, zoneList?)` - `zoneOf("fr").id` -> `"EU"`. `shipping_bad_country`, `shipping_no_zone`.
- `normalizeCountry("at")` -> `"AT"`.
- `ShippingRule` - `{ id, label, zones, fromGrams?, toGrams?, fromGross?, toGross?, price, freeFromGross?, deliveryDays }`.
  `from*` is inclusive, `to*` exclusive, so tiers `toGrams: 2000` and `fromGrams: 2000` do not overlap.
  `freeFromGross` is the free-shipping threshold: from that gross order value the price is 0.
- `quoteShipping({ country, weightGrams, orderGross, rules, zones?, from?, holidays?, timeZone? })` - all options that
  fit, cheapest first. Throws `shipping_no_option` when none fits.
  ```ts
  const rules = [{ id: "at", label: "Parcel", zones: ["AT"], toGrams: 2000, price: 490, freeFromGross: 5000,
    deliveryDays: { min: 1, max: 2 } }];
  quoteShipping({ country: "AT", weightGrams: 800, orderGross: 5000, rules });
  // [{ ruleId: "at", label: "Parcel", zone: "AT", price: 0, free: true, delivery: { minDays: 1, maxDays: 2 } }]
  ```
  With `from: new Date()` (and `holidays`) `delivery` also has `earliest` / `latest` as `"YYYY-MM-DD"`.
- `amountToFreeShipping(orderGross, threshold)` - cents still missing: `amountToFreeShipping(3000, 5000)` -> `2000`.
- `addBusinessDays(date, n, { holidays?, timeZone? })` - skips Saturday, Sunday and the ISO dates in `holidays`, keeps
  the wall-clock time in `timeZone` (default `Europe/Vienna`, also across daylight saving).
  `addBusinessDays(new Date("2026-04-02T10:00:00Z"), 2, { holidays })` -> `2026-04-07T10:00:00.000Z` (Easter Monday skipped).
- `isBusinessDay(date, { holidays?, timeZone? })` - boolean.
- `austrianHolidays(year)` - 13 `{ date, name }` entries: Neujahr, Heilige Drei Koenige, Staatsfeiertag, Mariae
  Himmelfahrt, Nationalfeiertag, Allerheiligen, Mariae Empfaengnis, Christtag, Stefanitag (fixed) and Ostermontag,
  Christi Himmelfahrt, Pfingstmontag, Fronleichnam (Easter-based).
- `austrianHolidayDates(fromYear, toYear)` - flat ISO list for `holidays`.
- `easterSunday(year)` - anonymous Gregorian algorithm (Meeus/Jones/Butcher), 1583-9999. `easterSunday(2026)` -> `"2026-04-05"`.

### Sources

- Easter-based holidays verified against https://www.timeanddate.com/holidays/austria/2026 (Ostermontag 6 April,
  Christi Himmelfahrt 14 May, Pfingstmontag 25 May, Fronleichnam 4 June 2026) and
  https://www.timeanddate.com/holidays/austria/2027 (29 March, 6 May, 17 May, 27 May 2027). The test suite asserts these.
- The nine fixed dates and the four Easter offsets (+1, +39, +50, +60 days) follow the same timeanddate national-holiday
  lists; the legal text of the Austrian holiday rule was not read for this module.
- Country list: the EU member states page (27 entries over two result pages), https://european-union.europa.eu/principles-countries-history/eu-countries_en.

---

## Module `store` (import from `@franzai/shopkit/store`)

## store

A tiny async document store with versions, and four adapters: memory, Cloudflare KV, Cloudflare D1 (SQLite) and Web
Storage. Write your shop logic against `DocStore<T>` once, pick the backend per environment. Documents must be
JSON-serialisable.

Import: `import { memoryStore, kvStore, sqlStore, localStorageStore, update } from "@franzai/shopkit/store";`

### DocStore<T>
```ts
get(id): Promise<{ doc, version } | undefined>
put(id, doc, { expectedVersion? }): Promise<{ doc, version }>   // versions start at 1
delete(id, { expectedVersion? }): Promise<boolean>              // true = something was removed
list({ prefix?, limit?, cursor? }): Promise<{ items: { id, doc, version }[]; cursor?: string }>
```
`expectedVersion` is optimistic concurrency: omit = overwrite, `0` = create only, `n` = only while the stored version is
`n`. A mismatch throws `KitError` `store_conflict` (status 409, `details: { id, expectedVersion, actualVersion }`).
`list` is ordered by id, `limit` 1..1000 (default 100); pass the returned `cursor` for the next page, no `cursor` = last page.
Errors: `store_conflict`, `store_bad_version`, `store_bad_list_options`, `store_corrupt`, `store_bad_table`.

### memoryStore() -> DocStore<T>
In-process, copies documents in and out. For tests, demos and local development.
```ts
const store = memoryStore<{ name: string }>();
await store.put("a", { name: "A" }, { expectedVersion: 0 }); // { doc, version: 1 }
```

### kvStore(kvNamespace, { prefix? }) -> DocStore<T>
Cloudflare Workers KV binding (`env.SHOP_KV`). Values are stored as `{"v":version,"d":doc}` under `prefix + id`.
KV has no compare-and-set and is eventually consistent: `expectedVersion` is checked by read-then-write, so it catches
stale edits but not two writers in the same instant. Use `sqlStore` when that matters (stock, balances).
```ts
const orders = kvStore<Order>(env.SHOP_KV, { prefix: "order:" });
```

### sqlStore(d1, { table? }) -> DocStore<T> & { ensureTable() }
Cloudflare D1. One table `(id TEXT PRIMARY KEY, doc TEXT, version INTEGER)`, default name `kit_documents`; the table is
created on first use (or call `ensureTable()` yourself, e.g. in a migration). Every write is a single SQL statement that
checks the version, so concurrency control is strict.
```ts
const stock = sqlStore<Stock>(env.DB, { table: "stock" });
await stock.put("sku-1", { onHand: 5 }, { expectedVersion: 1 });
```
`ensureTable(d1, { table })` is also exported on its own.

### localStorageStore(storage, { prefix? }) -> DocStore<T>
Any Web Storage object (`localStorage`, `sessionStorage`). Always set a `prefix`, the storage is shared with the page.
Storage quotas apply; the adapter does not hide them.

### update(store, id, change, { attempts? }) and withRetry(store, { attempts? })
Read-modify-write that retries on `store_conflict` (default 5 attempts, then the conflict is thrown). `change` gets the
current document (`undefined` when missing) and must be pure: it may run more than once.
```ts
await update(stock, "sku-1", (s) => ({ onHand: (s?.onHand ?? 0) - 1 }));
const counters = withRetry(store, { attempts: 10 });
await counters.update("visits", (c) => ({ n: (c?.n ?? 0) + 1 }));
```

### Testing notes
KV and D1 are tested against a real workerd through the `miniflare` devDependency, nothing is mocked. Node has no
`localStorage` without `--localstorage-file`, so that adapter is tested against a small spec-shaped Storage class, and
additionally against the runtime's real one when it exists.

---

## Module `http` (import from `@franzai/shopkit/http`)

## http

Helpers on the standard Web `Request` / `Response`, so the same handler runs in Cloudflare Workers, Deno, Node 20+ and
service workers. No router, no framework. All failures are `KitError`s; `errorResponse` turns them into answers.

Import: `import { readJson, json, errorResponse, cors, preflight, pageParams, idempotencyKeyOf, franzpayWebhookHandler } from "@franzai/shopkit/http";`

### readJson(request, schema, { maxBytes? }) -> Promise<T>
Checks `Content-Type` (`application/json` or `+json`), reads at most `maxBytes` (default 1,000,000, enforced while
streaming), parses and validates with the `ai` module's JSON Schema subset. Errors: 415 `http_unsupported_media_type`,
413 `http_body_too_large`, 400 `http_invalid_json`, 400 `http_invalid_body` (`details.issues`, paths start at `body`),
500 `http_schema_unsupported` (your schema uses a keyword the validator ignores).
```ts
const order = await readJson<{ email: string }>(request, { type: "object", required: ["email"], properties: { email: { type: "string" } } });
```

### json(data, init?) -> Response
`JSON.stringify` plus `content-type: application/json; charset=utf-8`; `init` is a normal `ResponseInit`.
```ts
return json({ id }, { status: 201 });
```

### errorResponse(error, { report? }) -> Response
A `KitError` about the visitor's request -> its `status` and `{ error: { code, message, fix, details } }`. Everything else
(other exceptions, status 500 and above, errors marked `internal` such as answers of the payment service) -> a generic 5xx
answer: visitors never see internal text. `report(error)` gets every hidden error, so write it to your log there.
```ts
try { return await handle(request); } catch (error) { return errorResponse(error, { report: log }); }
```

### cors(response, { origins, request?, ... }) and preflight(request, options) -> Response | undefined
`origins` is a list of exact origins or `"*"`. `cors` returns a copy of the response with `Access-Control-Allow-Origin`
when the `request`'s `Origin` is allowed. With a list it always adds `Origin` to `Vary` and keeps what `Vary` already has. `preflight` answers an
OPTIONS preflight with 204 (`methods`, `headers`, `maxAgeSeconds` optional) and returns `undefined` for every other request.
```ts
const options = { origins: ["https://shop.example.com"] };
const early = preflight(request, options);
if (early) return early;
return cors(json(data), { ...options, request });
```

### pageParams(url, { maxLimit?, defaultLimit? }) -> { limit, cursor? }
Reads `?limit=&cursor=`. No limit = `defaultLimit` (20), too large = clamped to `maxLimit` (100), junk = 400
`http_bad_page_params`. Feeds straight into `store.list`.
```ts
const { limit, cursor } = pageParams(request.url, { maxLimit: 50 });
```

### idempotencyKeyOf(request, { required? }) -> string | undefined
The `Idempotency-Key` header (1-255 printable ASCII characters, no spaces), `undefined` when absent; `required: true`
makes absence a 400. Invalid keys are 400 `http_idempotency_key_invalid`.

### franzpayWebhookHandler({ secret, onEvent, now?, toleranceSeconds?, maxBytes? }) -> (request) => Promise<Response>
POST handler for a FranzPay webhook endpoint. Reads the raw body, verifies `FranzPay-Signature` and age with
`franzpay.verifyWebhook`, awaits `onEvent(event)` and answers `200 { received: true }`. Bad signature / body = 400, other methods = 405, a `KitError` thrown in
`onEvent` = its own status, any other exception = 500. FranzPay retries every answer that is not 2xx, up to 3 times. Make `onEvent` idempotent: the same event can arrive twice.
```ts
export default { fetch: franzpayWebhookHandler({ secret: env.WHSEC, onEvent: async (event) => { await markPaid(event); } }) };
```

---

## Module `seo` (import from `@franzai/shopkit/seo`)

## seo

Plain data and text for search engines: slugs, schema.org JSON-LD, sitemap.xml, robots.txt, canonical URLs.
No HTML rendering. Put the JSON from `toJsonLdString` inside `<script type="application/ld+json">` yourself.

```ts
import { slugify, productJsonLd, sitemapXml, robotsTxt, canonicalUrl } from "@franzai/shopkit/seo";
```

### Exports

- `slugify(text, { maxLength? })` -> `"suesse-aepfel-and-oel"`. German umlauts and ss, other accents stripped, dashes
  deduped, cut at a dash (default 80). Throws `seo_empty_slug` if nothing is left.
- `productJsonLd({ product, offer, brand, url, images, rating? })` -> Product + Offer. `product`: `{ name, description?,
  sku?, mpn?, gtin?, category?, color? }` (GTIN check digit verified, property `gtin8/12/13/14` chosen by length).
  `offer`: `{ priceCents, currency, availability, priceValidUntil?, itemCondition?, shippingDetails?,
  hasMerchantReturnPolicy? }`. Price is a string with "." ("119.99"), availability a full `https://schema.org/InStock`
  URL. Images and the product URL must be absolute; price above 0 (merchant listings). `rating`: `{ value, count }`
  only for real customer ratings. Two-decimal currencies only.
- `toJsonLdString(data)` -> JSON with `<` escaped, safe inside a script tag. `priceString(cents)`, `AVAILABILITY`.
- `breadcrumbJsonLd([{ name, url }, ...])` -> BreadcrumbList, positions from 1.
- `organizationJsonLd({ name, url, logo?, sameAs?, email?, telephone?, vatId?, address? })`.
- `sitemapXml([{ loc, lastmod? }])` -> XML, escaped, UTF-8. At most 50,000 URLs and 50 MB per file (`seo_sitemap_too_many`);
  `splitSitemapUrls(urls)` chunks a long list. Google ignores priority and changefreq, so they are not offered.
  `escapeXml`, `SITEMAP_MAX_URLS`, `SITEMAP_MAX_BYTES`.
- `robotsTxt({ allow?, disallow?, sitemap?, userAgent? })` -> text ending in a newline.
- `canonicalUrl(base, path, { keepParams? })` -> absolute https URL, no fragment, only listed params (sorted).

### Sources (read for this module)

- Product snippet: https://developers.google.com/search/docs/appearance/structured-data/product-snippet
- Merchant listing: https://developers.google.com/search/docs/appearance/structured-data/merchant-listing
- Sitemaps: https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap
- robots.txt: https://developers.google.com/search/docs/crawling-indexing/robots/create-robots-txt
- Canonical URLs: https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls

Always validate your final page with Google's Rich Results Test: https://search.google.com/test/rich-results

Checked on 2026-12-16: a page with `productJsonLd` output (name, image, description, sku, mpn, gtin13, brand, offer with
price string, currency, availability, priceValidUntil, itemCondition, aggregateRating) gave 3 valid items in the Rich
Results Test: Product snippets, Merchant listings, Review snippets. Merchant listings named only optional fields as
missing: `validFrom`, `hasMerchantReturnPolicy`, `shippingDetails`. Pass the last two in for full merchant listings.

### Error codes

`seo_empty_slug`, `seo_bad_max_length`, `seo_jsonld_invalid`, `seo_sitemap_loc`, `seo_sitemap_lastmod`,
`seo_sitemap_too_many`, `seo_sitemap_too_big`, `seo_robots_path`, `seo_robots_sitemap`, `seo_canonical_foreign_host`.

---

## Module `i18n` (import from `@franzai/shopkit/i18n`)

## i18n

A tiny translator and locale formatting on `Intl`. No catalogs are shipped, no loader, no framework: you pass plain
objects. Defaults are `de-AT` and the time zone `Europe/Vienna`. Errors are `KitError`s with a code and a fix.

```ts
import { createTranslator, formatDate, negotiateLocale } from "@franzai/shopkit/i18n";
```

### Exports

- `createTranslator({ messages, locale, fallback })` -> `t(key, variables?)`.
  ```ts
  const t = createTranslator({
    messages: {
      de: { hello: "Hallo {name}!", items: { one: "{count} Artikel", other: "{count} Artikel" } },
      en: { hello: "Hello {name}!", items: { zero: "No items", one: "{count} item", other: "{count} items" } },
    },
    locale: "en", fallback: "de",
  });
  t("hello", { name: "Jane" });  // "Hello Jane!"
  t("items", { count: 5 });      // "5 items"
  ```
  Keys may be dotted for nested groups. An object whose keys are plural categories (`zero`, `one`, `two`, `few`, `many`,
  `other`) is chosen by `variables.count` with `Intl.PluralRules`; `zero` wins for 0 when present. A regional locale
  (`de-AT`) uses the catalog `de` when `de-AT` has none. `fallback` is tried only for keys the locale lacks.
  Throws `i18n_missing_key`, `i18n_missing_variable`, `i18n_missing_count`, `i18n_no_fallback`: a gap shows up in tests.
- `formatDate(value, { locale?, timeZone?, dateStyle? })` - `formatDate(new Date("2026-12-16T13:30:00Z"))` -> `"16.12.2026"`.
- `formatDateTime(value, { locale?, timeZone?, dateStyle?, timeStyle? })` -> `"16.12.2026, 14:30"`.
- `formatNumber(value, { locale?, minimumFractionDigits?, maximumFractionDigits? })` -> `formatNumber(1234.5, { minimumFractionDigits: 2 })`
  is `"1 234,50"`. Note: current `de-AT` data groups thousands with a (narrow) no-break space, not a dot; `de-DE` uses dots.
- `formatPercent(ratio, options?)` - `formatPercent(0.2)` -> `"20 %"` (no-break space before the sign).
- `negotiateLocale(acceptLanguageHeader, supported, fallback?)` - best supported locale by `q` weight; `de-AT` matches
  `de-AT`, then `de`, then any `de-*`; `*` picks the first supported; `q=0` is ignored; no match gives `fallback`, default
  the first supported locale. `negotiateLocale("fr, en;q=0.8", ["de", "en"])` -> `"en"`.
- `DEFAULT_LOCALE`, `DEFAULT_TIME_ZONE` - the defaults above.

Money formatting lives in `money` (`formatMoney`), not here.

### Sources

- Plural rules: `Intl.PluralRules`, https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/PluralRules
  (categories come from the CLDR data of the runtime).
- Accept-Language and q weights: RFC 9110 section 12.5.4, https://www.rfc-editor.org/rfc/rfc9110#section-12.5.4.

---

## Module `crypto` (import from `@franzai/shopkit/crypto`)

## crypto

Hashing, HMAC, constant-time compare, random tokens and base64url. Web Crypto only, runs in Node 20+, Workers, Deno
and browsers. Import: `@franzai/shopkit/crypto`.

### Exports
- `sha256Hex(input: string | Uint8Array): Promise<string>` - lower-case hex digest.
  `await sha256Hex("abc")` gives `"ba7816bf..."`.
- `hmacSha256Hex(secret, message): Promise<string>` - HMAC-SHA256 hex (text or bytes).
  `await hmacSha256Hex("Jefe", "what do ya want for nothing?")`.
- `safeEqual(a, b): boolean` - constant-time string compare. Always use it for signatures and tokens, never `===`.
- `randomToken(bytes = 32): string` - random bytes as base64url (no padding). `randomToken(16)` is 22 characters.
- `base64urlEncode(text)` / `base64urlDecode(value): string | undefined` - UTF-8 text, undefined when invalid.
- `base64urlEncodeBytes(bytes)` / `base64urlDecodeBytes(value): Uint8Array | undefined` - raw bytes.
- `bytesToHex(bytes): string` - lower-case hex.

Bad input to `randomToken` throws a `KitError` with code `crypto_bad_length`.

---

## Module `auth` (import from `@franzai/shopkit/auth`)

## auth

Stateless building blocks for login: signed tokens, magic links, cookies, rate limits, CSRF. Pure functions; time is
passed in as unix seconds (`now`), storage is yours. Import: `@franzai/shopkit/auth`.

### Signed tokens
- `signValue(secret, payload, expires, purpose?): Promise<string>` - `base64url(payload).expires.hmac`, safe in cookie or URL.
  Always give a `purpose`: a token made for one job is then refused everywhere else.
  `const t = await signValue(secret, "user:42", now + 3600, "session");`
- `verifyValue(secret, value, now, purpose?): Promise<VerifyResult>` - `{ ok: true, payload, expires }` or
  `{ ok: false, reason: "malformed" | "bad_signature" | "expired" }`.

### Magic links
- `createMagicLinkToken({ secret, subject, expires, id? }): Promise<string>` - signed token with a random id.
- `verifyMagicLinkToken(secret, token, now)` - `{ ok: true, subject, id, expires }` or `{ ok: false, reason }`.
- `magicLinkUrl(origin, path, token)` - `https://shop.example/login/verify?token=...`.

ONE-TIME USE IS YOUR STORAGE'S JOB. The kit is stateless: after a successful verify, insert `id` into a table (keep
it until `expires`) and refuse a token whose `id` is already there. Without that a link works until it expires.

### Cookies (pure strings)
- `serializeCookie(name, value, { maxAgeSec, path?, domain?, sameSite?, secure?, httpOnly? })` - `Set-Cookie` value;
  defaults `Path=/; SameSite=Lax; HttpOnly; Secure`. Throws `cookie_invalid` for values that could inject attributes.
- `clearCookie(name, path?, domain?)` - expires the cookie; pass the same path and domain it was set with.
- `parseCookies(header)` / `readCookie(header, name)` - from the request `Cookie` header.

### Rate limit (fixed window, state in, state out)
- `decideRateLimit(state | undefined, now, { limit, windowSec }): { allowed, state, retryAfterSec }`
  ```ts
  // `limits` is a sqlStore<RateState>: update() lets only one request at a time change the counter. Plain get + put
  // would let many parallel requests read the same count and all pass.
  let d: RateDecision | undefined;
  await update(limits, key, (state) => (d = decideRateLimit(state, now, { limit: 5, windowSec: 60 })).state);
  if (d?.allowed !== true) return new Response("slow down", { status: 429, headers: { "Retry-After": String(d?.retryAfterSec ?? 60) } });
  ```
- `encodeRateState(state)` / `decodeRateState(text)` - string form for storage.

### CSRF
- `deriveCsrfToken(secret, sessionId)` - token for a hidden form field or header.
- `verifyCsrfToken(secret, sessionId, token): Promise<boolean>` - constant time.

---

## Module `mail` (import from `@franzai/shopkit/mail`)

## mail

Everything to build, validate, plan and send transactional mail, without any template look or shop flow. Pure
functions; clock, fetch and ids are parameters. Import: `@franzai/shopkit/mail`.

### Addresses
- `isValidEmail(address)` - one plain address, no display name, list or line break. `isValidEmail("a@b.org")`.
- `domainOf("Anna@Example.COM")` is `"example.com"`; `localPartOf(address)` is the lower-case part before "@".
- `parseDomainList("example.org, @shop.example")` - `["example.org", "shop.example"]`.
- `isInternal(address, domains)` - exact domain match (subdomains do not count).

### Templates
- `renderTemplate("Hi {{name}}", { name: "Anna" }, { html?: true })` - `{{var}}` replacement; `html: true` escapes the
  values. A missing variable throws `mail_template_missing_var`. `escapeHtml(text)` is exported too.

### Raw message
- `buildRawMessage({ from: { address, name? }, to, subject, text, html, headers?, messageId, date, boundary })` -
  RFC 822 multipart/alternative, UTF-8 base64 parts, RFC 2047 subject and name, CRLF. Header-injection safe
  (`mail_header_invalid` for line breaks, bad addresses, reserved or non-ASCII extra headers;
  Cc, Bcc, Sender and Return-Path are reserved).
- Helpers: `encodeHeaderText`, `formatMailbox`, `foldHeader`, `base64Body`, `isAscii`, `formatRfc5322Date`.

### Daily caps in a time zone (DST safe)
- `dayKey(nowMs, "Europe/Vienna")` - `"2026-12-16"`.
- `dayStart(nowMs, tz)` / `nextDayStart(nowMs, tz)` - local midnight instants (23 h on 29.03.2026, 25 h on 25.10.2026).
- `countToday(timestampsMs, nowMs, tz)` and `remainingToday(sentToday, limit)`.

### Retry planning
- `DEFAULT_BACKOFF_SEC` = 1 min, 5 min, 30 min, 2 h, 6 h. `nextAttemptAt(nowMs, failedAttempts, schedule?)` gives the
  next instant or `undefined` when used up.
- `isQuotaError(text)` - Cloudflare `E_DAILY_LIMIT_EXCEEDED`.
- `planRetry({ now, failedAttempts, error, permanent?, schedule?, timeZone? })` returns
  `{ action: "retry", at }`, `{ action: "defer", at }` (quota: next local midnight) or `{ action: "fail" }`.
  Your queue stores `at` and the attempt count; the kit holds no state.

### Transports
`Transport = { send(message: MailMessage): Promise<{ messageId }> }` with `MailMessage = { from, to, subject, text,
html, headers? }`. Errors are KitErrors: `mail_quota_exceeded`, `mail_unknown_mailbox` and
`mail_foreign_domain` (both permanent), `mail_header_invalid`, `mail_send_failed`.
- `cloudflareTransport(env.EMAIL)` - Cloudflare Email Service binding, `send({ from: { email, name }, to, subject, text, html, headers })`.
- `httpMailboxTransport({ baseUrl, serviceToken, domains?, fetch?, now?, uuid? })` - appends the raw message to
  `/v1/mailboxes/<localpart>/folders/INBOX/messages` (internal mailboxes, no quota). The API sees only the part before
  the @, so mail to a domain not in `domains` (default: the sender's domain) is refused.

```ts
const transport = isInternal(to, internalDomains) ? mailbox : cloudflareTransport(env.EMAIL);
try {
  await transport.send({ from: { address: "shop@example.org" }, to, subject, text, html,
    headers: listUnsubscribeHeaders({ url: "https://shop.example/u/abc" }) });
} catch (error) {
  const plan = planRetry({ now: Date.now(), failedAttempts: attempts, error: String(error),
    permanent: isKitError(error) && ["mail_unknown_mailbox", "mail_foreign_domain"].includes(error.code) });
}
```

### Unsubscribe
- `listUnsubscribeHeaders({ url, mailto? })` - `List-Unsubscribe` + `List-Unsubscribe-Post: List-Unsubscribe=One-Click`
  (RFC 2369, RFC 8058). The URL must be https and accept POST.

---

## Module `jobs` (import from `@franzai/shopkit/jobs`)

## jobs

Retry schedule, job state machine and idempotency keys for background work (send mail, sync stock, retry a webhook).
Pure functions: you store the `JobState` wherever you like, the kit decides what happens next. Times are unix seconds.

```ts
import { newJob, transition, claimDecision, backoffSchedule } from "@franzai/shopkit/jobs";
```

### Backoff
- `DEFAULT_BACKOFF` - `{ baseSeconds: 60, factor: 5, maxSeconds: 7200, maxAttempts: 5 }`.
- `backoffSeconds(attempt, policy?)` - delay after the n-th failure: `backoffSeconds(2)` is `300`.
- `backoffSchedule(policy?)` - all delays: `[60, 300, 1500, 7200]`.
- `nextAttempt(now, attempt, policy?)` - unix time of the retry, `null` when out of attempts.

### State machine
Statuses: `queued`, `running`, `done`, `failed` (waiting for retry), `dead` (given up).
- `newJob(runAt)` - a queued job.
- `claimDecision(job, now, policy?)` - `{ claimable, reason }`; reasons `due`, `lease_expired`, `not_due`, `leased`, `finished`,
  `attempts_used` (the worker crashed in every attempt: send the event `fail`, the job becomes `dead`).
- `transition(job, event, now, policy?)` - events `claim` (with `leaseSeconds`), `succeed`, `fail`, `requeue` (dead only).
  Illegal moves throw a `KitError` (`jobs.illegal_transition`).

```ts
let job = newJob(now);
if (claimDecision(job, now).claimable) job = transition(job, { type: "claim", leaseSeconds: 60 }, now);
job = transition(job, { type: "fail" }, now); // status "failed", runAt = now + 60
```

### Keys
- `idempotencyKey(...parts)` - `idempotencyKey("order", 7)` is `"order|7"`; separators in parts are escaped.
- `utcDayKey(unix)` - `"2026-12-16"`.
- `dailyKey(unix, ...parts)` - once-per-day key.
- `alreadyDone(seen, key)` - is the key in the set of used keys.

---

## Module `reconcile` (import from `@franzai/shopkit/reconcile`)

## reconcile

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

### Exports
- `reconcile(payments, orders, refunds, options)` - returns `readonly Finding[]`, sorted by severity (high, medium,
  low) then key. Pass only orders whose payment falls inside the payment window plus all pending orders.
- `options.manualMethod` - `paymentMethod` of orders settled by hand (default `"bank_transfer"`); they are only
  reported when overdue, never matched with payments.
- Types: `PaymentRecord`, `OrderRecord`, `RefundRecord`, `Finding`, `FindingKind`, `Severity`, `SuggestedAction`,
  `ReconcileOptions`.

### Findings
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

---

## Module `accounting` (import from `@franzai/shopkit/accounting`)

## accounting

CSV export for spreadsheets and accountants, a booking journal with a configurable chart of accounts, and totals per
VAT rate. Money is integer cents, VAT rates are basis points (2000 = 20 %). Pure functions, no I/O.

```ts
import { toCsv, formatCents, buildJournal, journalPostings, isBalanced, documentTotals } from "@franzai/shopkit/accounting";
```

### CSV
- `toCsv(rows, { delimiter?, bom?, neutraliseFormulas? })` - RFC 4180: CRLF, quotes doubled, fields with delimiter,
  quote or line break quoted. Delimiter `,` `;` or tab. `bom: true` for German Excel. Text cells starting with
  `= + - @` (not plain numbers) get a leading `'` so a spreadsheet never runs them (on by default, `false` turns off).
- `csvField(cell, options?)` - one field.
- `formatCents(cents, "." | ",")` - `formatCents(2500, ",")` is `"25,00"`.

```ts
toCsv([["name", "total"], ["Anna", formatCents(2500, ",")]], { delimiter: ";", bom: true });
```

### Journal
- `ChartOfAccounts` - `{ clearing, vat, revenue: {category: account}, fallbackCategory, vatCodes: {bp: code} }`.
- `AUSTRIAN_EXAMPLE_CHART` - example data only (2800 clearing, 3500 VAT, 4000 revenue); pass your own.
- `buildJournal(documents, chart?)` - invoices (`S`, debit) and credit notes (`H`) to one booking row per non-empty line.
- `journalPostings(rows)` - debit/credit postings per account; `isBalanced(postings)` is true when debits equal credits.
- `journalCsvRows(rows, { currency?, decimalSeparator? })` - DATEV-like rows for `toCsv`.

```ts
const rows = buildJournal([{ kind: "invoice", number: "R-1", date: "2026-12-01", text: "Order 1",
  lines: [{ category: "goods", vatRateBp: 2000, net: 2000, vat: 400, gross: 2400 }] }]);
isBalanced(journalPostings(rows)); // true
```

### Totals
- `documentTotals({ kind, lines })` - per VAT rate (lowest first) plus overall net/vat/gross; credit notes come out
  negative, whatever the sign of the input lines.
- `combineTotals(documents)` - several documents (e.g. a month) netted into one per-rate report.

---

## Module `privacy` (import from `@franzai/shopkit/privacy`)

## privacy

GDPR helpers: anonymise personal data while keeping accounting records, export one person's data as JSON, find data
past its retention date. Pure functions; you load and save the records. Hashing uses Web Crypto (SHA-256), so the
hash functions are async. Times are unix seconds.

```ts
import { anonymiseEmail, exportBundle, retentionCheck } from "@franzai/shopkit/privacy";
```

### Anonymise
Pass a `secret` (a long random value from your server settings) to the three functions below. Without it anyone who has
the list can guess an address and check whether that person was a customer.
- `anonymiseEmail(email, secret?)` - `deleted-<12 hex>@deleted.invalid`, same address (trimmed, lowercase) gives the same result.
- `anonymiseName(name, secret?)` - `deleted customer <12 hex>`.
- `hashPrefix(text, secret?)` - the 12 hex characters used above.
- `planAnonymisation({ personal: { name: "label", email: "email", phone: "blank", note: "null" }, keep: ["gross"] }, prefix)`
  - replacement per personal field; fails (`privacy.field_clash`) if a field is also in `keep`.
- `anonymiseRecord(record, plan, keep?)` - copy with personal fields replaced, all other fields untouched. Nested fields are
  planned with a path (`"address.name"`, also through lists). A field with a personal name that the plan does not cover
  throws `privacy.field_missed`; name it in `keep` when it is not about the person (`["lines.name"]`).

```ts
const plan = planAnonymisation({ personal: { email: "email" }, keep: ["gross"] }, await hashPrefix("a@b.at", env.PRIVACY_SECRET));
anonymiseRecord({ email: "a@b.at", gross: 2500 }, plan); // { email: "deleted-...@deleted.invalid", gross: 2500 }
```

### Data export
- `exportBundle(sections, { subject, generatedAt, exclude? })` - `{ format: "data-export-v1", generated_at, subject,
  sections: { name: { count, records } } }`; `exclude` names fields (tokens, password hashes) removed at every depth.
- `exportBundleJson(bundle)` - pretty JSON text for download.

### Retention
- `deleteAfterDate(createdAt, { days })` - `createdAt + days`; `365 * 7` for 7 years.
- `isDueForDeletion({ id, deleteAfter }, now)` - true once `deleteAfter <= now`; `null` never.
- `retentionCheck(items, now)` - the due items, oldest first.

---

## Module `approvals` (import from `@franzai/shopkit/approvals`)

## approvals

Human-in-the-loop for risky actions (big refunds, mass mailings, deletions): a policy says which actions need a
human, a small state machine tracks the request. Pure functions; you store the `ApprovalState`. Times are unix seconds.

```ts
import { needsApproval, requestApproval, approvalTransition } from "@franzai/shopkit/approvals";
```

### Policy
- `ApprovalPolicy` - `{ maxAmount?, maxRecipients?, alwaysKinds, perKind? }`; amounts in cents. `perKind` limits
  replace the global ones for that kind.
- `needsApproval(policy, { kind, amount?, recipients? })` - true when the action is above a limit or in `alwaysKinds`,
  and when it cannot be judged: no number at all, or one that is negative, fractional or not a number.
  With the global limits a missing number is fine when the other one is given (a refund has no recipients). Give a kind its
  own `perKind` limits and every limited number becomes required.
- `approvalReason(policy, action)` - the reason text, `undefined` when the action may run alone.

```ts
const policy = { maxAmount: 10_000, maxRecipients: 50, alwaysKinds: ["delete_customer"] };
needsApproval(policy, { kind: "refund", amount: 25_000 }); // true
```

### State machine
Statuses: `pending`, `approved`, `rejected`, `executed`, `expired`.
- `requestApproval(now, ttlSeconds)` - new pending request; `ttlSeconds` must be above 0.
  Save the action (kind, amount, target) together with the request and run exactly that one after `execute`.
- `approvalTransition(state, "approve" | "reject" | "execute" | "expire", now)` - new state; illegal moves throw a
  `KitError` (`approvals.illegal_transition`). Decisions are final; an expired request cannot be approved or executed;
  `execute` works once.
- `currentStatus(state, now)` - the status including time-based expiry.
- `allowedEvents(state, now)` - the events possible now.

---

## Module `ai` (import from `@franzai/shopkit/ai`)

## ai

Talk to a model through OpenRouter, give it tools, let it loop, keep the books. No SDK, no zod: tools are a plain JSON
Schema object plus a small built-in validator. Model default: `anthropic/claude-sonnet-5.5` (checked against
https://openrouter.ai/api/v1/models on 2026-12-16: USD 2 / 10 per million prompt / completion tokens).

Import: `import { createOpenRouter, defineTool, runAgent, guardMoneyAction } from "@franzai/shopkit/ai";`

### createOpenRouter(options) -> client
`{ apiKey, model = DEFAULT_MODEL, fetch = globalThis.fetch, baseUrl, pricing, onCall }`. `client.complete({ messages,
tools, maxTokens, temperature })` returns `{ text, toolCalls, usage, record }`. Messages are
`{role:"system"|"user"|"assistant"|"tool", content}` (assistant may carry `toolCalls`, tool needs `toolCallId`).
```ts
const client = createOpenRouter({ apiKey: env.OPENROUTER_API_KEY, onCall: (r) => save(r) });
const { text, record } = await client.complete({ messages: [{ role: "user", content: "Hi" }], maxTokens: 100 });
```
`record` is the accounting row of that one call: `{ model, usage, costUsd, costSource: "provider"|"estimated"|"unknown",
ms, ok, error? }`. The provider-reported cost wins; otherwise the price list estimates it; unknown models report
`costUsd: undefined` (never a silent 0). Failures throw a `KitError` (`ai_http_error`, `ai_provider_error`,
`ai_bad_answer`) and still call `onCall` with `ok: false`.

### defineTool({ name, description, parameters, run }) -> Tool
`parameters` is JSON Schema with `type: "object"`. Supported subset: object (`properties`, `required`,
`additionalProperties: false`), string (`minLength`, `maxLength`), number, integer, boolean (`minimum`, `maximum`),
array (`items`, `minItems`, `maxItems`), `enum`. Anything else throws `schema_unsupported` at definition time.
Arguments are validated before `run`; problems are listed with paths (`arguments.qty: must be at least 1`).
```ts
const lookup = defineTool<{ sku: string }>({
  name: "lookup_stock", description: "Stock level of a product.",
  parameters: { type: "object", required: ["sku"], properties: { sku: { type: "string" } } },
  run: async ({ sku }) => ({ sku, inStock: 4 }),
});
```

### runAgent({ client, system, messages, tools, maxSteps, maxTokens?, temperature? }) -> AgentResult
The loop: ask, run requested tools, feed results back, repeat until the model answers without tool calls or
`maxSteps` model turns are used. Unknown tools, broken JSON, invalid arguments and thrown errors become
`{"error": "..."}` tool results the model can read and correct. Result: `{ text, messages, steps, records, usage,
costUsd, unknownCostCalls, finished }`; `finished: false` means it hit `maxSteps`. Each step:
`{ turn, call, ok, needsApproval, output }`.
```ts
const r = await runAgent({ client, system: "You help customers.", messages: [{ role: "user", content: "Is A1 in stock?" }],
  tools: [lookup], maxSteps: 5, maxTokens: 300 });
console.log(r.text, r.costUsd);
```

### guardMoneyAction({ limit, amountOf, isApproved?, movedBefore? }) -> (tool) => Tool
Wraps a tool that moves money (integer cents). `limit` is the SUM the AI may move alone through this guard, over all calls
and all tools it wraps: many small amounts reach it too. Make one guard per conversation and pass `movedBefore` (cents
already moved without a person, from your database) so that a new chat does not start at zero. Above the limit, or when the
call names no amount, the tool does NOT run and returns `{ status: "needs_approval", amount, limit, message }`; the loop marks that step `needsApproval: true` so your code
can hand it to a person. `checkMoneyAction(policy, args, moved?)` gives the same decision without a tool.
The guard knows amounts, not owners: check in `run` that the order belongs to the customer who is logged in (recipe 7).
```ts
const guard = guardMoneyAction({ limit: 5000, movedBefore: 1200, amountOf: (a) => (a as { cents?: number }).cents });
const refund = guard(refundTool);
```

### Also exported
`validateAgainstSchema(schema, value)` (list of problems, empty = valid), `assertSupportedSchema(schema)`,
`DEFAULT_MODEL`, `DEFAULT_BASE_URL`, `DEFAULT_PRICING`, `NEEDS_APPROVAL`, and the types `ChatMessage`, `Tool`,
`ToolSpec`, `ToolCall`, `CallRecord`, `Usage`, `Pricing`, `AgentResult`, `AgentStep`, `OpenRouterClient`.

---

## Module `analytics` (import from `@franzai/shopkit/analytics`)

## analytics

Pure numbers for a shop dashboard: funnel, period buckets, forecast, anomalies, FAQ search, budgets. Data in, results
out, no storage. Timestamps are unix seconds, days are `"YYYY-MM-DD"` keys.

Import: `import { computeFunnel, forecast } from "@franzai/shopkit/analytics";`

### Funnel
`computeFunnel([{ name, count }])` -> steps `{ name, count, rateFromPrevious, rateFromFirst, lost }` (rates 0..1, `undefined`
when the denominator is 0). `describeRate(part, whole)` -> `"12.5 % (25 of 200)"`: rates always travel with counts.
```ts
computeFunnel([{ name: "views", count: 1000 }, { name: "paid", count: 50 }])[1]; // rateFromFirst 0.05, lost 950
```

### Period buckets
`dayKey(unix, timeZone)`, `weekStart(day)` (Monday), `periodKey(day, period)`, `addDays`, `dayRange(from, to)`,
`fillDays(rows, from, to)` (zero-fills gaps), `aggregate(dayValues, "day"|"week"|"month")` -> `{ bucket, value, days }`,
`bucketTimed([{ at, value }], period, timeZone = "UTC")` (timestamps straight into buckets), `periodBounds`, `dayStartUnix`.
```ts
bucketTimed(orders.map((o) => ({ at: o.createdAt, value: o.total })), "week", "Europe/Vienna");
```

### Forecast and anomalies
`forecast(values, horizon)` -> `{ status: "ok", line, points: [{ step, trend, movingAverage, lower, upper }] }`: linear
trend (never below 0) with an approximate 95 % prediction interval; fewer than 7 values returns
`{ status: "not_enough_data", have, needed }`. `findAnomalies(values, threshold = 2.5)` flags z-scores in both directions
(`{ index, value, zScore, direction }`). Also `linearTrend`, `movingAverage`.
```ts
const f = forecast(dailyRevenue, 7); if (f.status === "ok") console.log(f.points[0]);
```

### FAQ search
`searchFaq(entries, query, limit = 3)` over `{ id, question, answer, keywords }`: keyword 3, question 2, answer 1 points,
simple stemming, stop words ignored, best first, score 0 dropped. `tokenize(text)`.
```ts
searchFaq(faq, "when does my delivery arrive")[0]?.entry.answer;
```

### Budgets
`budgetStatus(budget, actual, rules = DEFAULT_RULES)` -> `{ budget, actual, used, remaining, level }`, level `ok` below
80 %, `warning` from 80 %, `breached` from 100 %. `evaluateBudgets(budgets, actualsById)`, `levelFor(used, rules)`.
`newAlerts(statuses, bucketOf, firedKeys)` returns each crossing once per budget, period bucket and level; you store the keys.
```ts
const alerts = newAlerts(evaluateBudgets(budgets, actuals), () => "2026-12", fired);
```

---

## Module `time` (import from `@franzai/shopkit/time`)

## time

The clock checks every other module uses. A missing or broken time throws instead of making an expired login link,
voucher or webhook look valid. Import: `@franzai/shopkit/time`.

- `assertMillis(value, label?, code?)` - returns the value when it is a finite number (milliseconds), else throws `time_invalid`.
  `assertMillis(Date.now())`
- `assertUnixSeconds(value, label?, code?)` - the same for unix SECONDS; also refuses milliseconds passed by mistake.
  `assertUnixSeconds(Math.floor(Date.now() / 1000) + 900, "expires")`
- `DAY_MS`, `DAY_SECONDS`, `MAX_UNIX_SECONDS`.

Which unit? `auth`, `approvals`, `jobs`, `privacy` and `reconcile` use unix seconds. All other modules use milliseconds.
