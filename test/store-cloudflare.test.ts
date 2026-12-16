import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { ensureTable, kvStore, sqlStore, update } from "../src/store/index.ts";
import type { D1Like, KvNamespaceLike } from "../src/store/index.ts";
import { contract } from "./helpers/store-contract.ts";
import type { Doc } from "./helpers/store-contract.ts";

describe("kvStore and sqlStore on real workerd (miniflare)", () => {
  let mf: Miniflare;
  let kvCounter = 0;
  let dbCounter = 0;
  let kv: KvNamespaceLike;
  let db: D1Like;

  beforeAll(async () => {
    mf = new Miniflare(convertV4MiniflareOptions({
      modules: true,
      script: "export default { fetch() { return new Response('ok'); } }",
      compatibilityDate: "2026-12-01",
      kvNamespaces: ["KV"],
      d1Databases: ["DB"],
    }));
    await mf.ready;
    kv = (await mf.getKVNamespace("KV")) as unknown as KvNamespaceLike;
    db = (await mf.getD1Database("DB")) as unknown as D1Like;
  }, 120_000);

  afterAll(async () => {
    await mf?.dispose();
  });

  describe("kvStore", () => {
    contract(async () => kvStore<Doc>(kv, { prefix: `run${(kvCounter += 1)}:` }));

    it("stores under the prefix in the real namespace", async () => {
      await kvStore<Doc>(kv, { prefix: "raw:" }).put("a", { name: "A", qty: 1 });
      expect(await kv.get("raw:a")).toBe('{"v":1,"d":{"name":"A","qty":1}}');
    });

    it("keeps two prefixes apart", async () => {
      const one = kvStore<Doc>(kv, { prefix: "one:" });
      const two = kvStore<Doc>(kv, { prefix: "two:" });
      await one.put("a", { name: "A", qty: 1 });
      expect((await two.list()).items).toEqual([]);
    });
  });

  describe("sqlStore", () => {
    contract(async () => sqlStore<Doc>(db, { table: `docs_${(dbCounter += 1)}` }));

    it("ensureTable is idempotent and the layout is one table", async () => {
      await ensureTable(db, { table: "layout_check" });
      await ensureTable(db, { table: "layout_check" });
      const info = await db.prepare("PRAGMA table_info(layout_check)").all<{ name: string }>();
      expect(info.results.map((column) => column.name)).toEqual(["id", "doc", "version"]);
    });

    it("exposes ensureTable on the store and survives a second store on the same table", async () => {
      const first = sqlStore<Doc>(db, { table: "shared_tbl" });
      await first.ensureTable();
      await first.put("a", { name: "A", qty: 1 });
      expect((await sqlStore<Doc>(db, { table: "shared_tbl" }).get("a"))?.version).toBe(1);
    });

    it("rejects a table name that is not a plain identifier", async () => {
      expect(() => sqlStore<Doc>(db, { table: "x; DROP TABLE y" })).toThrowError(/plain identifier/);
    });

    it("lets exactly one of two parallel creates win (strict concurrency)", async () => {
      const store = sqlStore<Doc>(db, { table: "race_tbl" });
      await store.ensureTable();
      const results = await Promise.allSettled([
        store.put("r", { name: "one", qty: 1 }, { expectedVersion: 0 }),
        store.put("r", { name: "two", qty: 2 }, { expectedVersion: 0 }),
      ]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
    });

    it("never loses an increment across parallel update() calls", async () => {
      const store = sqlStore<Doc>(db, { table: "counter_tbl" });
      await store.put("n", { name: "N", qty: 0 });
      await Promise.all(Array.from({ length: 6 }, () =>
        update(store, "n", (current) => ({ name: "N", qty: (current?.qty ?? 0) + 1 }), { attempts: 30 })));
      expect((await store.get("n"))?.doc.qty).toBe(6);
    });
  });
});
