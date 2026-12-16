# i18n

A tiny translator and locale formatting on `Intl`. No catalogs are shipped, no loader, no framework: you pass plain
objects. Defaults are `de-AT` and the time zone `Europe/Vienna`. Errors are `KitError`s with a code and a fix.

```ts
import { createTranslator, formatDate, negotiateLocale } from "@franzai/shopkit/i18n";
```

## Exports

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

## Sources

- Plural rules: `Intl.PluralRules`, https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/PluralRules
  (categories come from the CLDR data of the runtime).
- Accept-Language and q weights: RFC 9110 section 12.5.4, https://www.rfc-editor.org/rfc/rfc9110#section-12.5.4.
