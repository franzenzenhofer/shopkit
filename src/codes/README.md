# codes

Readable voucher/gift codes, prefixed ids, document numbers and a gap-free counter. Import: `@franzai/shopkit/codes`.
Randomness and storage are passed in; the defaults use `crypto.getRandomValues`.

## randomCode(options?) -> string
Code from a readable alphabet (`READABLE_ALPHABET`: no 0 O 1 I L). Options: `alphabet`, `groups` (3), `groupSize` (4),
`prefix`, `checksum`, `random`. With `checksum: true` the last character is a check character.
```ts
randomCode({ prefix: "GIFT" });                  // "GIFT-7KQ2-M9XA-D4TR"
randomCode({ groups: 2, groupSize: 5, checksum: true });
```

## normaliseCode(input) -> string
Upper case, no spaces, dashes, dots or underscores: `normaliseCode(" gift 7kq2-m9xa ")` is `"GIFT7KQ2M9XA"`.

## parseCode(input, options?) -> string | undefined
Canonical dashed code, or `undefined` when length, prefix, alphabet or checksum do not fit. Use the same options as when
generating. `parseCode("gift 7kq2 m9xa d4tr", { prefix: "GIFT" })` gives `"GIFT-7KQ2-M9XA-D4TR"`.

## verifyCode(input, options?) -> boolean
`parseCode(...) !== undefined`. A checksum catches every single mistyped character.

## checkCharacter(payload, alphabet?) -> string
The check character that `randomCode({ checksum: true })` appends. Throws `invalid_code_character` for foreign characters.

## randomChars(alphabet, length, random?) -> string
Unbiased random characters. Throws `invalid_alphabet` or `random_source_unusable`.

## newId(prefix, random?, length = 20) -> string
`newId("ord")` gives `"ord_V1StGXR8Z5jdHi6BmyTq"`. Prefix: lower case letters and digits.

## formatNumber(prefix, year, n, width = 6) -> string
`formatNumber("INV", 2026, 1)` gives `"INV-2026-000001"`.

## nextNumber(store, key) -> Promise<number>
Gap-free counter: 1, 2, 3 ... `store` is `{ get(key), set(key, value) }`, sync or async (Map, KV, Durable Object, SQL).
The value is stored before it is returned, so a failed `set` burns no number. The store must serialise calls
(Durable Object, SQL transaction); two parallel calls on a plain KV can read the same value.
```ts
const map = new Map<string, number>();
const store = { get: (k: string) => map.get(k), set: (k: string, v: number) => { map.set(k, v); } };
formatNumber("INV", 2026, await nextNumber(store, "invoice-2026")); // "INV-2026-000001"
```

Also exported: `BASE62_ALPHABET`, `cryptoRandom`, types `CodeOptions`, `RandomBytes`, `CounterStore`.
