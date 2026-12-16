import type { DocStore, ListOptions, ListPage, PutOptions, DeleteOptions, StoredItem, Versioned } from "./types.ts";
import { assertExpectedVersion, conflict, decodeRecord, encodeRecord, listLimit, nextVersion } from "./types.ts";

/** The Web Storage shape (`localStorage`, `sessionStorage`). */
export interface StorageLike {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface LocalStorageStoreOptions {
  /** Prepended to every id. Strongly recommended: the storage is shared with the rest of the page. */
  readonly prefix?: string;
}

/** Store on Web Storage. Synchronous underneath, so version checks are race-free inside one tab. */
export const localStorageStore = <T>(storage: StorageLike, options: LocalStorageStoreOptions = {}): DocStore<T> => {
  const base = options.prefix ?? "";

  const read = (id: string): Versioned<T> | undefined => {
    const text = storage.getItem(base + id);
    return text === null ? undefined : decodeRecord<T>(id, text);
  };

  const ownIds = (prefix: string): string[] => {
    const ids: string[] = [];
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key !== null && key.startsWith(base + prefix)) ids.push(key.slice(base.length));
    }
    return ids.sort();
  };

  return {
    async get(id) {
      return read(id);
    },
    async put(id, doc, putOptions?: PutOptions) {
      const version = nextVersion(id, read(id)?.version, putOptions?.expectedVersion);
      storage.setItem(base + id, encodeRecord(doc, version));
      return { doc, version };
    },
    async delete(id, deleteOptions?: DeleteOptions) {
      assertExpectedVersion(deleteOptions?.expectedVersion);
      const current = read(id);
      if (deleteOptions?.expectedVersion !== undefined && deleteOptions.expectedVersion !== (current?.version ?? 0)) {
        return conflict(id, deleteOptions.expectedVersion, current?.version);
      }
      if (current === undefined) return false;
      storage.removeItem(base + id);
      return true;
    },
    async list(listOptions?: ListOptions): Promise<ListPage<T>> {
      const limit = listLimit(listOptions);
      const after = listOptions?.cursor;
      const ids = ownIds(listOptions?.prefix ?? "").filter((id) => after === undefined || id > after);
      const page = ids.slice(0, limit);
      const items = page.map((id): StoredItem<T> => ({ id, ...(read(id) as Versioned<T>) }));
      return ids.length > limit ? { items, cursor: page[page.length - 1] } : { items };
    },
  };
};
