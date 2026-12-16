# shipping

Shipping zones as data, rate rules by weight and order value, a free-shipping threshold, delivery windows and
business-day maths with Austrian public holidays. No carrier APIs, no labels. Money is integer cents; errors are
`KitError`s with a code and a fix.

```ts
import { quoteShipping, addBusinessDays, austrianHolidayDates } from "@franzai/shopkit/shipping";
```

## Exports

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

## Sources

- Easter-based holidays verified against https://www.timeanddate.com/holidays/austria/2026 (Ostermontag 6 April,
  Christi Himmelfahrt 14 May, Pfingstmontag 25 May, Fronleichnam 4 June 2026) and
  https://www.timeanddate.com/holidays/austria/2027 (29 March, 6 May, 17 May, 27 May 2027). The test suite asserts these.
- The nine fixed dates and the four Easter offsets (+1, +39, +50, +60 days) follow the same timeanddate national-holiday
  lists; the legal text of the Austrian holiday rule was not read for this module.
- Country list: the EU member states page (27 entries over two result pages), https://european-union.europa.eu/principles-countries-history/eu-countries_en.
