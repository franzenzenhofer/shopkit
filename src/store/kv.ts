import type { DocStore, ListOptions, ListPage, PutOptions, DeleteOptions, StoredItem, Versioned } from "./types.ts";
import { assertExpectedVersion, conflict, decodeRecord, encodeRecord, listLimit, nextVersion } from "./types.ts";

/** The part of a Cloudflare KV namespace binding the adapter uses. */
export interface KvNamespaceLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
  list(options: { prefix?: string; limit?: number; cursor?: string }): Promise<{
    keys: ReadonlyArray<{ name: string }>;
    list_complete: boolean;
    cursor?: string;
  }>;
}

export interface KvStoreOptions {
  /** Prepended to every id, e.g. `"orders:"`. Default none. */
  readonly prefix?: string;
}

/**
 * Store on a Cloudflare KV namespace. KV has no compare-and-set and is eventually consistent, so
 * `expectedVersion` is checked by read-then-write: it catches stale edits, not two writers in the same instant.
 * Use `sqlStore` when you need strict optimistic concurrency.
 */
export const kvStore = <T>(kv: KvNamespaceLike, options: KvStoreOptions = {}): DocStore<T> => {
  const base = options.prefix ?? "";

  const read = async (id: string): Promise<Versioned<T> | undefined> => {
    const text = await kv.get(base + id);
    return text === null ? undefined : decodeRecord<T>(id, text);
  };

  return {
    get: read,
    async put(id, doc, putOptions?: PutOptions) {
      const version = nextVersion(id, (await read(id))?.version, putOptions?.expectedVersion);
      await kv.put(base + id, encodeRecord(doc, version));
      return { doc, version };
    },
    async delete(id, deleteOptions?: DeleteOptions) {
      assertExpectedVersion(deleteOptions?.expectedVersion);
      const current = await read(id);
      if (deleteOptions?.expectedVersion !== undefined && deleteOptions.expectedVersion !== (current?.version ?? 0)) {
        return conflict(id, deleteOptions.expectedVersion, current?.version);
      }
      if (current === undefined) return false;
      await kv.delete(base + id);
      return true;
    },
    async list(listOptions?: ListOptions): Promise<ListPage<T>> {
      const page = await kv.list({ prefix: base + (listOptions?.prefix ?? ""), limit: listLimit(listOptions),
        ...(listOptions?.cursor === undefined ? {} : { cursor: listOptions.cursor }) });
      const found = await Promise.all(page.keys.map(async (key): Promise<StoredItem<T> | undefined> => {
        const id = key.name.slice(base.length);
        const record = await read(id);
        return record === undefined ? undefined : { id, ...record };
      }));
      const items = found.filter((item): item is StoredItem<T> => item !== undefined);
      return page.list_complete || page.cursor === undefined ? { items } : { items, cursor: page.cursor };
    },
  };
};
