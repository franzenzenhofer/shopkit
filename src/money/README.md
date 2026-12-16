# money

Money as integer cents. 12.50 is `1250`. Never store or add money as a float. The currency is only a label for
formatting and parsing; nothing here knows about euros or any other currency. Errors are `KitError`s with a code.

```ts
import { formatMoney, parseMoney, allocate } from "@franzai/shopkit/money";
```

## Exports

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

## Error codes

`money_not_cents`, `money_bad_scale`, `money_bad_percent`, `money_bad_weights`, `money_parse`.
