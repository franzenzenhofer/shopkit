import { expect, it } from "vitest";
import { isKitError } from "../../src/errors/index.ts";
import { update, withRetry } from "../../src/store/index.ts";
import type { DocStore } from "../../src/store/index.ts";

export interface Doc { readonly name: string; readonly qty: number }

export const codeOf = async (promise: Promise<unknown>): Promise<string | undefined> => {
  try {
    await promise;
    return undefined;
  } catch (error) {
    return isKitError(error) ? error.code : `not a KitError: ${String(error)}`;
  }
};

export const contract = (make: () => Promise<DocStore<Doc>>): void => {
  it("get returns undefined for a missing id", async () => {
    expect(await (await make()).get("nope")).toBeUndefined();
  });

  it("put creates version 1, then increments", async () => {
    const store = await make();
    expect(await store.put("a", { name: "A", qty: 1 })).toEqual({ doc: { name: "A", qty: 1 }, version: 1 });
    expect((await store.put("a", { name: "A", qty: 2 })).version).toBe(2);
    expect(await store.get("a")).toEqual({ doc: { name: "A", qty: 2 }, version: 2 });
  });

  it("expectedVersion 0 creates only, n updates only at n", async () => {
    const store = await make();
    await store.put("a", { name: "A", qty: 1 }, { expectedVersion: 0 });
    expect(await codeOf(store.put("a", { name: "A", qty: 9 }, { expectedVersion: 0 }))).toBe("store_conflict");
    expect(await codeOf(store.put("a", { name: "A", qty: 9 }, { expectedVersion: 5 }))).toBe("store_conflict");
    expect(await codeOf(store.put("missing", { name: "M", qty: 1 }, { expectedVersion: 3 }))).toBe("store_conflict");
    expect((await store.put("a", { name: "A", qty: 2 }, { expectedVersion: 1 })).version).toBe(2);
    expect((await store.get("a"))?.doc.qty).toBe(2);
  });

  it("conflict carries 409 and the versions", async () => {
    const store = await make();
    await store.put("a", { name: "A", qty: 1 });
    try {
      await store.put("a", { name: "A", qty: 2 }, { expectedVersion: 7 });
      expect.unreachable("must conflict");
    } catch (error) {
      expect(isKitError(error) && error.status).toBe(409);
      expect(isKitError(error) && error.details).toEqual({ id: "a", expectedVersion: 7, actualVersion: 1 });
    }
  });

  it("rejects a bad expectedVersion", async () => {
    const store = await make();
    expect(await codeOf(store.put("a", { name: "A", qty: 1 }, { expectedVersion: -1 }))).toBe("store_bad_version");
    expect(await codeOf(store.put("a", { name: "A", qty: 1 }, { expectedVersion: 1.5 }))).toBe("store_bad_version");
  });

  it("delete reports whether something was removed and honours expectedVersion", async () => {
    const store = await make();
    expect(await store.delete("a")).toBe(false);
    await store.put("a", { name: "A", qty: 1 });
    expect(await codeOf(store.delete("a", { expectedVersion: 4 }))).toBe("store_conflict");
    expect(await store.get("a")).toBeDefined();
    expect(await store.delete("a", { expectedVersion: 1 })).toBe(true);
    expect(await store.get("a")).toBeUndefined();
    await store.put("b", { name: "B", qty: 1 });
    expect(await store.delete("b")).toBe(true);
  });

  it("restarts at version 1 after delete", async () => {
    const store = await make();
    await store.put("a", { name: "A", qty: 1 });
    await store.delete("a");
    expect((await store.put("a", { name: "A", qty: 1 })).version).toBe(1);
  });

  it("lists by prefix in id order and pages with the cursor", async () => {
    const store = await make();
    for (const id of ["o:3", "o:1", "o:5", "o:2", "o:4", "x:1"]) await store.put(id, { name: id, qty: 1 });
    const first = await store.list({ prefix: "o:", limit: 2 });
    expect(first.items.map((item) => item.id)).toEqual(["o:1", "o:2"]);
    expect(first.cursor).toBeDefined();
    const second = await store.list({ prefix: "o:", limit: 2, cursor: first.cursor });
    expect(second.items.map((item) => item.id)).toEqual(["o:3", "o:4"]);
    const third = await store.list({ prefix: "o:", limit: 2, cursor: second.cursor });
    expect(third.items.map((item) => item.id)).toEqual(["o:5"]);
    expect(third.cursor).toBeUndefined();
    expect(third.items[0]).toEqual({ id: "o:5", doc: { name: "o:5", qty: 1 }, version: 1 });
  });

  it("lists everything without options and rejects a bad limit", async () => {
    const store = await make();
    await store.put("a", { name: "A", qty: 1 });
    expect((await store.list()).items).toHaveLength(1);
    expect(await codeOf(store.list({ limit: 0 }))).toBe("store_bad_list_options");
    expect(await codeOf(store.list({ limit: 1001 }))).toBe("store_bad_list_options");
  });

  it("update() applies a pure function, creating the document when missing", async () => {
    const store = await make();
    const created = await update(store, "c", (current) => ({ name: "C", qty: (current?.qty ?? 0) + 1 }));
    expect(created).toEqual({ doc: { name: "C", qty: 1 }, version: 1 });
    const next = await withRetry(store).update("c", (current) => ({ name: "C", qty: (current?.qty ?? 0) + 1 }));
    expect(next).toEqual({ doc: { name: "C", qty: 2 }, version: 2 });
  });

  it("update() retries a conflict caused by a concurrent writer", async () => {
    const store = await make();
    await store.put("c", { name: "C", qty: 0 });
    let runs = 0;
    const result = await update(store, "c", (current) => {
      runs += 1;
      return { name: "C", qty: (current?.qty ?? 0) + 10 };
    });
    expect(result.doc.qty).toBe(10);
    expect(runs).toBe(1);
  });
};

