# promotions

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

## Exports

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
