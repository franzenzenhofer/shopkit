import { fail } from "../errors/index.ts";
import { valuesAt } from "./query.ts";

export type Filter =
  | { readonly field: string; readonly equals: unknown }
  | { readonly field: string; readonly in: readonly unknown[] }
  | { readonly field: string; readonly range: { readonly min?: number; readonly max?: number } };

export interface SortKey {
  readonly field: string;
  readonly direction?: "asc" | "desc";
}

const matches = (item: unknown, filter: Filter): boolean => {
  const values = valuesAt(item, filter.field);
  if ("equals" in filter) return values.some((value) => value === filter.equals);
  if ("in" in filter) return values.some((value) => filter.in.includes(value));
  const { min, max } = filter.range;
  return values.some((value) => typeof value === "number" && (min === undefined || value >= min) && (max === undefined || value <= max));
};

/** Keeps items that satisfy EVERY filter. A list field (tags) matches when any element matches. Range is inclusive. */
export const filterItems = <T>(items: readonly T[], filters: readonly Filter[]): readonly T[] =>
  items.filter((item) => filters.every((filter) => matches(item, filter)));

const compareValues = (a: unknown, b: unknown, collator: Intl.Collator): number => {
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (typeof a === "boolean" && typeof b === "boolean") return Number(a) - Number(b);
  return collator.compare(String(a), String(b));
};

/** A new array ordered by the keys in turn. Text uses the locale's collation (default "de-AT"), missing values go last. */
export const sortItems = <T>(items: readonly T[], keys: readonly SortKey[], options: { readonly locale?: string } = {}): readonly T[] => {
  if (keys.length === 0) {
    return fail({ code: "search_no_sort_key", message: "sortItems needs at least one key.", fix: 'Pass [{ field: "price" }].' });
  }
  const collator = new Intl.Collator(options.locale ?? "de-AT", { numeric: true, sensitivity: "base" });
  const compare = (a: T, b: T): number => {
    for (const key of keys) {
      const left = valuesAt(a, key.field)[0];
      const right = valuesAt(b, key.field)[0];
      if (left === undefined || right === undefined) {
        if (left !== right) return left === undefined ? 1 : -1;
        continue;
      }
      const order = compareValues(left, right, collator);
      if (order !== 0) return key.direction === "desc" ? -order : order;
    }
    return 0;
  };
  return items.map((item, index) => ({ item, index })).sort((a, b) => compare(a.item, b.item) || a.index - b.index).map(({ item }) => item);
};
