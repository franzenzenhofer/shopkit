/** Reads `a.b.c` from an object; arrays on the way are flattened. Returns every value found. */
export const valuesAt = (item: unknown, path: string): readonly unknown[] =>
  path.split(".").reduce<readonly unknown[]>(
    (current, key) => current.flatMap((value) => {
      if (value === null || typeof value !== "object") return [];
      const next = (value as Record<string, unknown>)[key];
      return Array.isArray(next) ? next : [next];
    }), [item]).filter((value) => value !== undefined && value !== null);
