import { fail } from "../errors/index.ts";
import type { DocStore, ListOptions, ListPage, PutOptions, DeleteOptions, StoredItem, Versioned } from "./types.ts";
import { assertExpectedVersion, conflict, listLimit } from "./types.ts";

export interface D1StatementLike {
  bind(...values: unknown[]): D1StatementLike;
  first<R = Record<string, unknown>>(): Promise<R | null>;
  run(): Promise<{ meta?: { changes?: number } }>;
  all<R = Record<string, unknown>>(): Promise<{ results: R[] }>;
}

/** The part of a Cloudflare D1 database the adapter uses. */
export interface D1Like {
  prepare(query: string): D1StatementLike;
}

export interface SqlStoreOptions {
  /** Table name (letters, digits, underscore). Default `kit_documents`. */
  readonly table?: string;
}

export interface SqlStore<T> extends DocStore<T> {
  /** Creates the table when missing. Called automatically before the first operation; call it yourself in a migration. */
  ensureTable(): Promise<void>;
}

const DEFAULT_TABLE = "kit_documents";
const TABLE_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;

const tableOf = (options: SqlStoreOptions): string => {
  const table = options.table ?? DEFAULT_TABLE;
  if (!TABLE_NAME.test(table)) {
    return fail({ code: "store_bad_table", message: `Table name '${table}' is not a plain identifier.`,
      fix: "Use letters, digits and underscore only, starting with a letter or underscore." });
  }
  return table;
};

/** Creates the one-table layout `(id TEXT PRIMARY KEY, doc TEXT, version INTEGER)` when it does not exist. */
export const ensureTable = async (db: D1Like, options: SqlStoreOptions = {}): Promise<void> => {
  const table = tableOf(options);
  await db.prepare(`CREATE TABLE IF NOT EXISTS ${table} (id TEXT PRIMARY KEY NOT NULL, doc TEXT NOT NULL, version INTEGER NOT NULL)`).run();
};

interface Row { readonly id: string; readonly doc: string; readonly version: number }

/** Store on Cloudflare D1 (SQLite). Versions are checked inside one SQL statement, so concurrency control is strict. */
export const sqlStore = <T>(db: D1Like, options: SqlStoreOptions = {}): SqlStore<T> => {
  const table = tableOf(options);
  let ready: Promise<void> | undefined;
  const ensure = (): Promise<void> => (ready ??= ensureTable(db, { table }).catch((error: unknown) => {
    ready = undefined;
    throw error;
  }));

  const versionOf = async (id: string): Promise<number | undefined> =>
    (await db.prepare(`SELECT version FROM ${table} WHERE id = ?`).bind(id).first<{ version: number }>())?.version;

  const write = async (id: string, doc: string, expected: number | undefined): Promise<number | undefined> => {
    const sql = expected === undefined
      ? `INSERT INTO ${table} (id, doc, version) VALUES (?1, ?2, 1) ON CONFLICT(id) DO UPDATE SET doc = excluded.doc, version = ${table}.version + 1 RETURNING version`
      : expected === 0
        ? `INSERT INTO ${table} (id, doc, version) VALUES (?1, ?2, 1) ON CONFLICT(id) DO NOTHING RETURNING version`
        : `UPDATE ${table} SET doc = ?2, version = version + 1 WHERE id = ?1 AND version = ?3 RETURNING version`;
    const bound = expected === undefined || expected === 0 ? [id, doc] : [id, doc, expected];
    return (await db.prepare(sql).bind(...bound).first<{ version: number }>())?.version;
  };

  return {
    ensureTable: ensure,
    async get(id): Promise<Versioned<T> | undefined> {
      await ensure();
      const row = await db.prepare(`SELECT doc, version FROM ${table} WHERE id = ?`).bind(id).first<Row>();
      return row === null ? undefined : { doc: JSON.parse(row.doc) as T, version: row.version };
    },
    async put(id, doc, putOptions?: PutOptions) {
      assertExpectedVersion(putOptions?.expectedVersion);
      await ensure();
      const version = await write(id, JSON.stringify(doc), putOptions?.expectedVersion);
      if (version === undefined) return conflict(id, putOptions?.expectedVersion ?? 0, await versionOf(id));
      return { doc, version };
    },
    async delete(id, deleteOptions?: DeleteOptions) {
      assertExpectedVersion(deleteOptions?.expectedVersion);
      await ensure();
      const expected = deleteOptions?.expectedVersion;
      if (expected === 0) {
        const actual = await versionOf(id);
        return actual === undefined ? false : conflict(id, 0, actual);
      }
      const versionTest = expected === undefined ? "" : " AND version = ?2";
      const result = await db.prepare(`DELETE FROM ${table} WHERE id = ?1${versionTest}`)
        .bind(...(expected === undefined ? [id] : [id, expected])).run();
      if ((result.meta?.changes ?? 0) > 0) return true;
      if (expected !== undefined && (await versionOf(id)) !== undefined) return conflict(id, expected, await versionOf(id));
      return expected === undefined ? false : conflict(id, expected, undefined);
    },
    async list(listOptions?: ListOptions): Promise<ListPage<T>> {
      const limit = listLimit(listOptions);
      await ensure();
      const prefix = listOptions?.prefix ?? "";
      const rows = await db.prepare(
        `SELECT id, doc, version FROM ${table} WHERE substr(id, 1, length(?1)) = ?1 AND id > ?2 ORDER BY id LIMIT ?3`,
      ).bind(prefix, listOptions?.cursor ?? "", limit + 1).all<Row>();
      const page = rows.results.slice(0, limit);
      const items = page.map((row): StoredItem<T> => ({ id: row.id, doc: JSON.parse(row.doc) as T, version: row.version }));
      return rows.results.length > limit ? { items, cursor: page[page.length - 1]?.id } : { items };
    },
  };
};
