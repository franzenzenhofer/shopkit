import { fail } from "../errors/index.ts";

export interface PageOptions<T> {
  /** The `nextCursor` of the previous page. Leave out for the first page. */
  readonly cursor?: string;
  readonly limit: number;
  /** A stable unique key per item. With it the cursor survives items being added or removed; without it the cursor is an offset. */
  readonly keyOf?: (item: T) => string;
}

export interface Page<T> {
  readonly items: readonly T[];
  /** Pass it back as `cursor` for the next page; undefined on the last page. */
  readonly nextCursor?: string;
  readonly total: number;
}

export const MAX_PAGE_SIZE = 500;

const toBase64Url = (text: string): string => {
  const binary = String.fromCharCode(...new TextEncoder().encode(text));
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

const fromBase64Url = (cursor: string): string => {
  const base64 = cursor.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
  return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
};

const badCursor = (): never => fail({ code: "search_invalid_cursor", message: "The cursor is not valid for this list.",
  fix: "Use the nextCursor of the previous page unchanged, or start again without a cursor." });

const decode = (cursor: string): { readonly k?: string; readonly o?: number } => {
  try {
    const parsed: unknown = JSON.parse(fromBase64Url(cursor));
    if (parsed !== null && typeof parsed === "object") return parsed as { k?: string; o?: number };
  } catch {
    return badCursor();
  }
  return badCursor();
};

const startOf = <T>(items: readonly T[], options: PageOptions<T>): number => {
  if (options.cursor === undefined) return 0;
  const { k, o } = decode(options.cursor);
  if (options.keyOf !== undefined) {
    const index = typeof k === "string" ? items.findIndex((item) => options.keyOf?.(item) === k) : -1;
    return index === -1 ? badCursor() : index + 1;
  }
  return Number.isSafeInteger(o) && (o as number) >= 0 && (o as number) <= items.length ? (o as number) : badCursor();
};

/** One page of a list with an opaque base64url cursor to the next one. */
export const paginate = <T>(items: readonly T[], options: PageOptions<T>): Page<T> => {
  if (!Number.isSafeInteger(options.limit) || options.limit < 1 || options.limit > MAX_PAGE_SIZE) {
    fail({ code: "search_invalid_limit", message: `limit must be a whole number from 1 to ${MAX_PAGE_SIZE}, got ${String(options.limit)}.`,
      fix: "Pass for example limit: 20." });
  }
  const start = startOf(items, options);
  const end = start + options.limit;
  const page = items.slice(start, end);
  const last = page[page.length - 1];
  if (end >= items.length || last === undefined) return { items: page, total: items.length };
  const payload = options.keyOf === undefined ? { o: end } : { k: options.keyOf(last) };
  return { items: page, nextCursor: toBase64Url(JSON.stringify(payload)), total: items.length };
};
