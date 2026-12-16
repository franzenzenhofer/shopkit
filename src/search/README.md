# search

Text search over plain objects, with no index and no storage: it works on the array you pass in. Handles German
umlauts, prefixes and one typo, plus filters, sorting and cursor pagination.

```ts
import { searchProducts, filterItems, sortItems, paginate } from "@franzai/shopkit/search";

const hits = searchProducts(items, "müller hemd", { fields: ["name", "tags"], weights: { name: 3 }, limit: 50 });
const cheap = filterItems(hits.map((h) => h.item), [{ field: "price", range: { max: 6000 } }]);
const page = paginate(sortItems(cheap, [{ field: "price" }]), { limit: 20 }); // page.nextCursor for the next one
```

## Exports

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

## Error codes

`search_empty_query`, `search_no_fields`, `search_no_sort_key`, `search_invalid_limit`, `search_invalid_cursor`.
