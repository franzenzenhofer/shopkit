import type { DocStore, ListOptions, ListPage, PutOptions, DeleteOptions, Versioned } from "./types.ts";
import { assertExpectedVersion, conflict, listLimit, nextVersion } from "./types.ts";

/** In-process store for tests and demos. Documents are copied in and out (`structuredClone`), so callers never share state. */
export const memoryStore = <T>(): DocStore<T> => {
  const records = new Map<string, Versioned<T>>();

  return {
    async get(id) {
      const found = records.get(id);
      return found === undefined ? undefined : { doc: structuredClone(found.doc), version: found.version };
    },
    async put(id, doc, options?: PutOptions) {
      const version = nextVersion(id, records.get(id)?.version, options?.expectedVersion);
      records.set(id, { doc: structuredClone(doc), version });
      return { doc: structuredClone(doc), version };
    },
    async delete(id, options?: DeleteOptions) {
      assertExpectedVersion(options?.expectedVersion);
      const current = records.get(id);
      if (options?.expectedVersion !== undefined && options.expectedVersion !== (current?.version ?? 0)) {
        return conflict(id, options.expectedVersion, current?.version);
      }
      return records.delete(id);
    },
    async list(options?: ListOptions): Promise<ListPage<T>> {
      const limit = listLimit(options);
      const prefix = options?.prefix ?? "";
      const after = options?.cursor;
      const ids = [...records.keys()].filter((id) => id.startsWith(prefix) && (after === undefined || id > after)).sort();
      const page = ids.slice(0, limit);
      const items = page.map((id) => ({ id, doc: structuredClone((records.get(id) as Versioned<T>).doc),
        version: (records.get(id) as Versioned<T>).version }));
      return ids.length > limit ? { items, cursor: page[page.length - 1] } : { items };
    },
  };
};
