import { fail } from "../errors/index.ts";

/** A stored document with its version. Versions start at 1 and grow by 1 on every write. */
export interface Versioned<T> {
  readonly doc: T;
  readonly version: number;
}

export interface StoredItem<T> extends Versioned<T> {
  readonly id: string;
}

export interface PutOptions {
  /** Omit = write regardless. `0` = create only (conflict when it exists). `n` = update only while the version is n. */
  readonly expectedVersion?: number;
}

export interface DeleteOptions {
  /** Omit = delete regardless. `n` = delete only while the version is n. */
  readonly expectedVersion?: number;
}

export interface ListOptions {
  /** Only ids starting with this prefix. */
  readonly prefix?: string;
  /** 1..1000, default 100. */
  readonly limit?: number;
  /** The `cursor` of the previous page. */
  readonly cursor?: string;
}

export interface ListPage<T> {
  readonly items: readonly StoredItem<T>[];
  /** Present when more items follow: pass it as `cursor` to get the next page. */
  readonly cursor?: string;
}

export interface DocStore<T> {
  /** The document and its version, or `undefined` when the id does not exist. */
  get(id: string): Promise<Versioned<T> | undefined>;
  /** Writes the document and returns the new version. Throws `store_conflict` when `expectedVersion` does not match. */
  put(id: string, doc: T, options?: PutOptions): Promise<Versioned<T>>;
  /** True when something was deleted. Throws `store_conflict` when `expectedVersion` does not match. */
  delete(id: string, options?: DeleteOptions): Promise<boolean>;
  list(options?: ListOptions): Promise<ListPage<T>>;
}

export const DEFAULT_LIST_LIMIT = 100;
export const MAX_LIST_LIMIT = 1000;

export const conflict = (id: string, expected: number, actual: number | undefined): never =>
  fail({
    code: "store_conflict", status: 409,
    message: `Document '${id}' is at version ${actual ?? "none (missing)"}, expected ${expected}.`,
    fix: "Read the document again and retry with its current version, or use update() to retry automatically.",
    details: { id, expectedVersion: expected, actualVersion: actual ?? 0 },
  });

/** Validates list options and returns the effective limit. */
export const listLimit = (options: ListOptions | undefined): number => {
  const limit = options?.limit ?? DEFAULT_LIST_LIMIT;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIST_LIMIT) {
    return fail({ code: "store_bad_list_options", message: `limit must be an integer from 1 to ${MAX_LIST_LIMIT}, got ${String(limit)}.`,
      fix: `Pass limit between 1 and ${MAX_LIST_LIMIT} and page with the returned cursor.` });
  }
  return limit;
};

export const assertExpectedVersion = (expected: number | undefined): void => {
  if (expected !== undefined && (!Number.isInteger(expected) || expected < 0)) {
    fail({ code: "store_bad_version", message: `expectedVersion must be an integer >= 0, got ${String(expected)}.`,
      fix: "Use 0 to create, or the version number returned by get() / put()." });
  }
};

/** The on-disk shape used by the key/value adapters. */
export const encodeRecord = (doc: unknown, version: number): string => JSON.stringify({ v: version, d: doc });

export const decodeRecord = <T>(id: string, text: string): Versioned<T> => {
  try {
    const parsed = JSON.parse(text) as { v?: unknown; d?: unknown };
    if (typeof parsed.v === "number") return { doc: parsed.d as T, version: parsed.v };
  } catch {
    // falls through to the error below
  }
  return fail({ code: "store_corrupt", status: 500, message: `Stored value of '${id}' is not a versioned record.`,
    fix: "Only write this key space through the store, or delete the foreign key." });
};

/** Throws `store_conflict` when the record is not at the expected version (0 = must not exist). */
export const checkVersion = (id: string, current: number | undefined, expected: number | undefined): void => {
  assertExpectedVersion(expected);
  if (expected !== undefined && expected !== (current ?? 0)) conflict(id, expected, current);
};

/** Next version for a key/value adapter, checking `expectedVersion` against the current one. */
export const nextVersion = (id: string, current: number | undefined, expected: number | undefined): number => {
  checkVersion(id, current, expected);
  return (current ?? 0) + 1;
};
