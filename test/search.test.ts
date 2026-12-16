import { describe, expect, it } from "vitest";
import { isKitError } from "../src/errors/index.ts";
import {
  editDistance, filterItems, normalizeText, paginate, searchProducts, sortItems, tokenize,
} from "../src/search/index.ts";
import { listings, type Listing } from "./helpers/catalog-fixture.ts";

const codeOf = (run: () => unknown): string => {
  try {
    run();
  } catch (error) {
    if (isKitError(error)) return error.code;
    throw error;
  }
  return "no error";
};

const FIELDS = ["name", "description", "tags"];
const slugs = (hits: readonly { readonly item: Listing }[]): string[] => hits.map((hit) => hit.item.slug);

describe("normalizeText and tokenize", () => {
  it("folds case, accents and ß", () => {
    expect(normalizeText("Müller Straße Café")).toBe("muller strasse cafe");
    expect(normalizeText("ÄÖÜ")).toBe("aou");
    expect(normalizeText("Müller Bär", { transliterate: true })).toBe("mueller baer");
  });

  it("splits into words", () => {
    expect(tokenize("Kaffee-Kanne, 1 Liter!")).toEqual(["kaffee", "kanne", "1", "liter"]);
  });

  it("measures Damerau-Levenshtein distance", () => {
    expect(editDistance("kanne", "kanne")).toBe(0);
    expect(editDistance("kanne", "kanen")).toBe(1);
    expect(editDistance("kanne", "kann")).toBe(1);
    expect(editDistance("kanne", "kaffee")).toBe(3);
  });
});

describe("searchProducts", () => {
  it("matches German umlaut and ae spellings alike", () => {
    expect(slugs(searchProducts(listings, "muller", { fields: FIELDS }))).toEqual(["leinenhemd"]);
    expect(slugs(searchProducts(listings, "mueller", { fields: FIELDS }))).toEqual(["leinenhemd"]);
    expect(slugs(searchProducts(listings, "straße", { fields: ["name"] }))).toEqual(["strassenkarte"]);
    expect(slugs(searchProducts(listings, "cafe", { fields: ["name"] }))).toEqual(["cafe-tasse"]);
  });

  it("finds prefixes and ranks exact words above them", () => {
    const hits = searchProducts(listings, "kaff", { fields: ["name", "tags"] });
    expect(slugs(hits)).toEqual(["kaffeekanne"]);
    const wool = searchProducts(listings, "wool", { fields: ["name", "tags"] });
    expect(wool[0]?.score).toBeGreaterThan(0);
    expect(slugs(wool)).toContain("blanket");
  });

  it("tolerates one typo from 5 letters, not below", () => {
    expect(slugs(searchProducts(listings, "kaffekanne", { fields: ["name"] }))).toEqual(["kaffeekanne"]);
    expect(slugs(searchProducts(listings, "cutting bord", { fields: ["name", "description"] }))).toEqual([]);
    expect(slugs(searchProducts(listings, "cuttign board", { fields: ["name"] }))).toEqual(["cutting-board"]);
    expect(slugs(searchProducts(listings, "pna", { fields: ["tags"] }))).toEqual([]);
  });

  it("requires every query word", () => {
    expect(slugs(searchProducts(listings, "warm socks", { fields: FIELDS }))).toEqual(["wool-socks"]);
    expect(slugs(searchProducts(listings, "warm kerze", { fields: FIELDS }))).toEqual([]);
  });

  it("weights fields and honours the limit", () => {
    const plain = searchProducts(listings, "wolle", { fields: ["name", "description", "tags"] });
    const weighted = searchProducts(listings, "wolle", { fields: ["name", "description", "tags"], weights: { tags: 5 } });
    expect(weighted[0]?.item.slug).toBe("decke");
    expect(weighted[0]?.score).toBeGreaterThan(plain[0]?.score ?? 0);
    expect(searchProducts(listings, "wool", { fields: FIELDS, limit: 1 })).toHaveLength(1);
  });

  it("fails on an empty query or no fields", () => {
    expect(codeOf(() => searchProducts(listings, " !! ", { fields: FIELDS }))).toBe("search_empty_query");
    expect(codeOf(() => searchProducts(listings, "x", { fields: [] }))).toBe("search_no_fields");
  });
});

describe("filterItems and sortItems", () => {
  it("combines equals, in and range with AND", () => {
    expect(filterItems(listings, [{ field: "category", equals: "kitchen" }]).map((l) => l.slug))
      .toEqual(["coffee-pot", "cast-pan", "cutting-board"]);
    expect(filterItems(listings, [{ field: "category", in: ["books", "home"] }, { field: "price", range: { max: 1000 } }])
      .map((l) => l.slug)).toEqual(["candle"]);
    expect(filterItems(listings, [{ field: "price", range: { min: 9900, max: 12900 } }]).map((l) => l.slug))
      .toEqual(["bergschuh", "trail-shoe"]);
  });

  it("matches list fields when any element matches", () => {
    expect(filterItems(listings, [{ field: "tags", equals: "wandern" }]).map((l) => l.slug)).toEqual(["bergschuh", "rucksack"]);
  });

  it("sorts by several keys, stable, new array", () => {
    const sorted = sortItems(listings, [{ field: "price", direction: "desc" }, { field: "name" }]);
    expect(sorted[0]?.slug).toBe("bergschuh");
    expect(sorted.slice(-2).map((l) => l.slug)).toEqual(["candle", "kerze"]);
    expect(sorted).not.toBe(listings);
    expect(listings[0]?.slug).toBe("leinenhemd");
  });

  it("sorts text with locale rules and missing values last", () => {
    const rows = [{ n: "Zebra" }, { n: "Äpfel" }, {}, { n: "apfel" }];
    expect(sortItems(rows, [{ field: "n" }]).map((r) => (r as { n?: string }).n)).toEqual(["Äpfel", "apfel", "Zebra", undefined]);
    expect(codeOf(() => sortItems(rows, []))).toBe("search_no_sort_key");
  });
});

describe("paginate", () => {
  it("walks the whole list with opaque offset cursors", () => {
    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const page = paginate(listings, { cursor, limit: 8 });
      seen.push(...page.items.map((l) => l.slug));
      expect(page.total).toBe(20);
      cursor = page.nextCursor;
      if (cursor !== undefined) expect(cursor).toMatch(/^[A-Za-z0-9_-]+$/);
    } while (cursor !== undefined);
    expect(seen).toEqual(listings.map((l) => l.slug));
  });

  it("with keyOf the cursor survives items disappearing", () => {
    const first = paginate(listings, { limit: 5, keyOf: (l) => l.slug });
    const shorter = listings.filter((l) => l.slug !== "leinenhemd");
    const second = paginate(shorter, { cursor: first.nextCursor, limit: 5, keyOf: (l) => l.slug });
    expect(second.items.map((l) => l.slug)[0]).toBe(listings[5]?.slug);
  });

  it("returns no cursor on the last page and rejects bad input", () => {
    expect(paginate(listings, { limit: 20 }).nextCursor).toBeUndefined();
    expect(codeOf(() => paginate(listings, { cursor: "%%%", limit: 5 }))).toBe("search_invalid_cursor");
    expect(codeOf(() => paginate(listings, { cursor: btoa("[1]"), limit: 5 }))).toBe("search_invalid_cursor");
    expect(codeOf(() => paginate(listings, { limit: 0 }))).toBe("search_invalid_limit");
    expect(codeOf(() => paginate(listings, { cursor: "eyJrIjoibm9wZSJ9", limit: 5, keyOf: (l) => l.slug }))).toBe("search_invalid_cursor");
  });
});
