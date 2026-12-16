import { afterAll, describe, expect, it } from "vitest";
import { localStorageStore, memoryStore, update } from "../src/store/index.ts";
import type { StorageLike } from "../src/store/index.ts";
import { codeOf, contract } from "./helpers/store-contract.ts";
import type { Doc } from "./helpers/store-contract.ts";

/** A real, spec-shaped Web Storage (Node has none without --localstorage-file): insertion order, string values. */
class MemoryStorage implements StorageLike {
  private readonly map = new Map<string, string>();
  get length(): number { return this.map.size; }
  key(index: number): string | null { return [...this.map.keys()][index] ?? null; }
  getItem(key: string): string | null { return this.map.get(key) ?? null; }
  setItem(key: string, value: string): void { this.map.set(key, String(value)); }
  removeItem(key: string): void { this.map.delete(key); }
}

const runtimeLocalStorage = (): StorageLike | undefined => {
  try {
    const candidate = (globalThis as { localStorage?: StorageLike }).localStorage;
    return candidate !== undefined && typeof candidate.getItem === "function" ? candidate : undefined;
  } catch {
    return undefined;
  }
};

describe("update() retry behaviour (memory store, concurrent writers)", () => {
  it("never loses an increment across parallel updates", async () => {
    const store = memoryStore<Doc>();
    await store.put("n", { name: "N", qty: 0 });
    await Promise.all(Array.from({ length: 8 }, () =>
      update(store, "n", (current) => ({ name: "N", qty: (current?.qty ?? 0) + 1 }), { attempts: 20 })));
    expect((await store.get("n"))?.doc.qty).toBe(8);
  });

  it("gives up with store_conflict after the attempts are used", async () => {
    const store = memoryStore<Doc>();
    await store.put("n", { name: "N", qty: 0 });
    const code = await codeOf(update(store, "n", (current) => {
      void store.put("n", { name: "N", qty: (current?.qty ?? 0) + 100 });
      return { name: "N", qty: 1 };
    }, { attempts: 3 }));
    expect(code).toBe("store_conflict");
  });

  it("passes non-conflict errors through unchanged", async () => {
    const store = memoryStore<Doc>();
    expect(await codeOf(update(store, "n", () => {
      throw new Error("boom");
    }))).toMatch(/not a KitError/);
  });
});

describe("memoryStore", () => {
  contract(async () => memoryStore<Doc>());

  it("isolates stored documents from caller mutation", async () => {
    const store = memoryStore<{ list: string[] }>();
    const doc = { list: ["a"] };
    await store.put("x", doc);
    doc.list.push("b");
    expect((await store.get("x"))?.doc.list).toEqual(["a"]);
  });
});

describe("localStorageStore (spec-shaped Storage implementation)", () => {
  contract(async () => localStorageStore<Doc>(new MemoryStorage(), { prefix: "t:" }));

  it("keeps foreign keys out of list() and respects the prefix", async () => {
    const storage = new MemoryStorage();
    storage.setItem("other", "not ours");
    const store = localStorageStore<Doc>(storage, { prefix: "shop:" });
    await store.put("a", { name: "A", qty: 1 });
    expect(storage.getItem("shop:a")).toBe('{"v":1,"d":{"name":"A","qty":1}}');
    expect((await store.list()).items.map((item) => item.id)).toEqual(["a"]);
  });

  it("fails loudly on a foreign value under its prefix", async () => {
    const storage = new MemoryStorage();
    storage.setItem("shop:a", "plain text");
    expect(await codeOf(localStorageStore<Doc>(storage, { prefix: "shop:" }).get("a"))).toBe("store_corrupt");
  });
});

const realLocalStorage = runtimeLocalStorage();
if (realLocalStorage === undefined) {
  console.warn("[store.test] skipped: this runtime has no global localStorage (Node needs --localstorage-file); " +
    "the adapter is tested against the spec-shaped MemoryStorage above.");
}
describe.skipIf(realLocalStorage === undefined)("localStorageStore on the runtime's real localStorage", () => {
  const prefix = `shopkit-test-${Date.now()}:`;
  afterAll(() => {
    const storage = realLocalStorage as StorageLike;
    for (let i = storage.length - 1; i >= 0; i -= 1) {
      const key = storage.key(i);
      if (key?.startsWith(prefix)) storage.removeItem(key);
    }
  });
  contract(async () => localStorageStore<Doc>(realLocalStorage as StorageLike, { prefix: `${prefix}${Math.random()}:` }));
});
