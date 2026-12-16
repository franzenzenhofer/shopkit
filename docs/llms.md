# @franzai/shopkit: guide for coding agents

shopkit is a library of small, pure TypeScript functions for building an online shop. It does the parts that are easy
to get wrong (money in cents, VAT that adds up, readable codes, voucher balances, order states, payment confirmation,
webhook signatures, raw emails, retries, CSV exports, AI tools). It contains NO user interface, NO pages, NO
framework, NO database and NO shop flow: the shop, its look, its data model and its wording are yours to design.

## Install and import
- Install the tarball you were given: `npm install /path/to/franzai-shopkit-0.1.0.tgz`.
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
routes: keep the cart in a cookie, a database row or memory, and pass it back in. Prices are gross cents (`money`),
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
- `validateCart(cart, options?)` - for a cart read back from outside; returns it or throws.
- `cartTotals(cart, { taxRateOf? })` -> `{ lines, count, gross, net, vat, byRate }`. Each line is `unitPrice * quantity`
  with the VAT split at its rate: `taxRateOf(line)` first, then `line.rateBp`, else 0. `byRate` is the VAT table.
- Options (`CartOptions`): `maxQuantity` (per line), `maxLines`. Both default to no limit; put YOUR rule here.
- Types: `Cart`, `CartLine`, `CartItemInput`, `CartOptions`, `TotalsOptions`, `TotalLine`, `CartTotals`.

### Error codes

`cart_invalid_item`, `cart_invalid_quantity`, `cart_quantity_limit`, `cart_too_many_lines`, `cart_line_missing`,
`cart_price_changed`, `cart_duplicate_line` (plus `money_not_cents` for a bad price).

`cartTotals(...).lines` has `id`, `gross` and `rateBp`, so it plugs straight into `promotions.applyPromotion`.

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
`maxUses`, `perCustomerLimit` (`null` = unlimited), `lineIds` (empty = all lines).

A refusal (expired, used up) is a normal answer and is returned, not thrown. A broken promotion definition
(percent 150, fractional cents) throws `promo_bad_definition`.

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
`refund_exceeds_initial`, `invalid_amount` (400).

### issueVoucher({ amount, currency, now, code?, codeOptions?, expiresAt?, validityDays? })
```ts
const { voucher, event } = issueVoucher({ amount: 5000, currency: "EUR", now: Date.now(), validityDays: 365,
  codeOptions: { prefix: "GIFT" } });
```
Code is generated with `codes.randomCode` unless you pass `code` (check that it is free in your store first).

### redeem(voucher, amount, now, reference?)
Partial redemption. At exactly 0 the status becomes `redeemed`. `redeem(v, 1200, now, "order 17")`.

### voidVoucher(voucher, now, reason?)
Cancels the voucher (balance 0; the lost balance is the event `amount`). Redeemed or already void vouchers are refused.

### refundToVoucher(voucher, amount, now, reference?)
Puts money back (store credit); never above `initial`; a used-up voucher becomes `active` again. Refused when void or expired.

### voucherSummary(voucher, now)
`{ code, status, initial, balance, used, currency, expiresAt, daysLeft, redeemable }` with expiry applied.

### effectiveStatus(voucher, now)
`"expired"` for an active voucher past `expiresAt`, otherwise the stored status.
The stored `status` is never changed to `expired` for you; derive it with `effectiveStatus` or `voucherSummary`.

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

## Module `franzpay` (import from `@franzai/shopkit/franzpay`)

## franzpay

Typed client for FranzPay (Stripe-shaped play money, FES), webhook signature check and the "never trust the redirect"
confirmation. Import: `@franzai/shopkit/franzpay`. Amounts are integer cents. All failures are `KitError`
(`franzpay_<code>` for API errors with FranzPay's `message` and `fix`, status = HTTP status).

### createFranzPay({ secretKey, apiBase?, fetch? })
```ts
const fp = createFranzPay({ secretKey: process.env.FRANZPAY_SECRET_KEY! });
```
Defaults: `apiBase` `https://franzpay.franzai.com/v1`, `fetch` globalThis.fetch. A `pk_` key throws `franzpay_bad_key`.

- `fp.createCheckoutSession({ lineItems, successUrl, cancelUrl, clientReferenceId, metadata?, idempotencyKey? })`
  -> session with `id`, `url` (send the customer there), `amount_total`. Line item: `{ name, unit_amount, quantity }`.
  Use a stable `idempotencyKey` per order so a retry returns the same session.
- `fp.getCheckoutSession(id)` -> session (`payment_status`, `payment`, `client_reference_id`).
- `isPaid(session)` -> true only when `payment_status === "paid"`.
- `fp.createRefund({ payment, amount?, reason?, idempotencyKey? })` -> refund. `payment` is `session.payment` (`pi_...`).
- `fp.listEvents({ after?, limit?, type? })` -> `{ data, has_more }`. With `after` oldest first (poll loop: store the
  last id as cursor after fulfilling); without, newest first.
- `fp.listPayments({ startingAfter?, limit? })` -> `{ data, has_more }`, newest first.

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
`payment_amount_mismatch`, `payment_reference_mismatch`. Call it from webhook, poller and thank-you page alike; make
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
- `signValue(secret, payload, expires): Promise<string>` - `base64url(payload).expires.hmac`, safe in cookie or URL.
  `const t = await signValue(secret, "user:42", now + 3600);`
- `verifyValue(secret, value, now): Promise<VerifyResult>` - `{ ok: true, payload, expires }` or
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
- `clearCookie(name, path?)` - expires the cookie.
- `parseCookies(header)` / `readCookie(header, name)` - from the request `Cookie` header.

### Rate limit (fixed window, state in, state out)
- `decideRateLimit(state | undefined, now, { limit, windowSec }): { allowed, state, retryAfterSec }`
  ```ts
  const d = decideRateLimit(decodeRateState(await kv.get(key)), now, { limit: 5, windowSec: 60 });
  await kv.put(key, encodeRateState(d.state));
  if (!d.allowed) return new Response("slow down", { status: 429, headers: { "Retry-After": String(d.retryAfterSec) } });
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
  (`mail_header_invalid` for line breaks, bad addresses, reserved or non-ASCII extra headers).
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
html, headers? }`. Errors are KitErrors: `mail_quota_exceeded`, `mail_unknown_mailbox` (permanent), `mail_send_failed`.
- `cloudflareTransport(env.EMAIL)` - Cloudflare Email Service binding, `send({ from: { email, name }, to, subject, text, html, headers })`.
- `httpMailboxTransport({ baseUrl, serviceToken, fetch?, now?, uuid? })` - appends the raw message to
  `/v1/mailboxes/<localpart>/folders/INBOX/messages` (internal mailboxes, no quota).

```ts
const transport = isInternal(to, internalDomains) ? mailbox : cloudflareTransport(env.EMAIL);
try {
  await transport.send({ from: { address: "shop@example.org" }, to, subject, text, html,
    headers: listUnsubscribeHeaders({ url: "https://shop.example/u/abc" }) });
} catch (error) {
  const plan = planRetry({ now: Date.now(), failedAttempts: attempts, error: String(error),
    permanent: isKitError(error) && error.code === "mail_unknown_mailbox" });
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
- `claimDecision(job, now)` - `{ claimable, reason }`; reasons `due`, `lease_expired`, `not_due`, `leased`, `finished`.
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
- `anonymiseEmail(email)` - `deleted-<12 hex>@deleted.invalid`, same address (trimmed, lowercase) gives the same result.
- `anonymiseName(name)` - `deleted customer <12 hex>`.
- `hashPrefix(text)` - the 12 hex characters used above.
- `planAnonymisation({ personal: { name: "label", email: "email", phone: "blank", note: "null" }, keep: ["gross"] }, prefix)`
  - replacement per personal field; fails (`privacy.field_clash`) if a field is also in `keep`.
- `anonymiseRecord(record, plan)` - copy with personal fields replaced, all other fields untouched.

```ts
const plan = planAnonymisation({ personal: { email: "email" }, keep: ["gross"] }, await hashPrefix("a@b.at"));
anonymiseRecord({ email: "a@b.at", gross: 2500 }, plan); // { email: "deleted-...@deleted.invalid", gross: 2500 }
```

### Data export
- `exportBundle(sections, { subject, generatedAt, exclude? })` - `{ format: "data-export-v1", generated_at, subject,
  sections: { name: { count, records } } }`; `exclude` names fields (tokens, password hashes) removed everywhere.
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
- `needsApproval(policy, { kind, amount?, recipients? })` - true when the action is above a limit or in `alwaysKinds`.
- `approvalReason(policy, action)` - the reason text, `undefined` when the action may run alone.

```ts
const policy = { maxAmount: 10_000, maxRecipients: 50, alwaysKinds: ["delete_customer"] };
needsApproval(policy, { kind: "refund", amount: 25_000 }); // true
```

### State machine
Statuses: `pending`, `approved`, `rejected`, `executed`, `expired`.
- `requestApproval(now, ttlSeconds)` - new pending request.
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

### guardMoneyAction({ limit, amountOf, isApproved? }) -> (tool) => Tool
Wraps a tool that moves money (integer cents). Up to `limit` it runs; above it the tool does NOT run and returns
`{ status: "needs_approval", amount, limit, message }`; the loop marks that step `needsApproval: true` so your code
can hand it to a person. `checkMoneyAction(policy, args)` gives the same decision without a tool.
```ts
const refund = guardMoneyAction({ limit: 5000, amountOf: (a) => (a as { cents: number }).cents })(refundTool);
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
