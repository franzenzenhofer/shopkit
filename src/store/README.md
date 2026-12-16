# store

A tiny async document store with versions, and four adapters: memory, Cloudflare KV, Cloudflare D1 (SQLite) and Web
Storage. Write your shop logic against `DocStore<T>` once, pick the backend per environment. Documents must be
JSON-serialisable.

Import: `import { memoryStore, kvStore, sqlStore, localStorageStore, update } from "@franzai/shopkit/store";`

## DocStore<T>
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

## memoryStore() -> DocStore<T>
In-process, copies documents in and out. For tests, demos and local development.
```ts
const store = memoryStore<{ name: string }>();
await store.put("a", { name: "A" }, { expectedVersion: 0 }); // { doc, version: 1 }
```

## kvStore(kvNamespace, { prefix? }) -> DocStore<T>
Cloudflare Workers KV binding (`env.SHOP_KV`). Values are stored as `{"v":version,"d":doc}` under `prefix + id`.
KV has no compare-and-set and is eventually consistent: `expectedVersion` is checked by read-then-write, so it catches
stale edits but not two writers in the same instant. Use `sqlStore` when that matters (stock, balances).
```ts
const orders = kvStore<Order>(env.SHOP_KV, { prefix: "order:" });
```

## sqlStore(d1, { table? }) -> DocStore<T> & { ensureTable() }
Cloudflare D1. One table `(id TEXT PRIMARY KEY, doc TEXT, version INTEGER)`, default name `kit_documents`; the table is
created on first use (or call `ensureTable()` yourself, e.g. in a migration). Every write is a single SQL statement that
checks the version, so concurrency control is strict.
```ts
const stock = sqlStore<Stock>(env.DB, { table: "stock" });
await stock.put("sku-1", { onHand: 5 }, { expectedVersion: 1 });
```
`ensureTable(d1, { table })` is also exported on its own.

## localStorageStore(storage, { prefix? }) -> DocStore<T>
Any Web Storage object (`localStorage`, `sessionStorage`). Always set a `prefix`, the storage is shared with the page.
Storage quotas apply; the adapter does not hide them.

## update(store, id, change, { attempts? }) and withRetry(store, { attempts? })
Read-modify-write that retries on `store_conflict` (default 5 attempts, then the conflict is thrown). `change` gets the
current document (`undefined` when missing) and must be pure: it may run more than once.
```ts
await update(stock, "sku-1", (s) => ({ onHand: (s?.onHand ?? 0) - 1 }));
const counters = withRetry(store, { attempts: 10 });
await counters.update("visits", (c) => ({ n: (c?.n ?? 0) + 1 }));
```

## Testing notes
KV and D1 are tested against a real workerd through the `miniflare` devDependency, nothing is mocked. Node has no
`localStorage` without `--localstorage-file`, so that adapter is tested against a small spec-shaped Storage class, and
additionally against the runtime's real one when it exists.
