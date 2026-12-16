import { fail } from "../../src/errors/index.ts";
import { errorResponse, json, pageParams } from "../../src/http/index.ts";
import { filterItems, paginate, searchProducts, sortItems } from "../../src/search/index.ts";
import type { Filter } from "../../src/search/index.ts";

interface Listing {
  readonly slug: string;
  readonly name: string;
  readonly price: number;
}

/** GET /products?q=tee&max=2000&limit=20&cursor=... over the list you pass in (from your catalog or database). */
export const productsEndpoint = (request: Request, listings: readonly Listing[]): Response => {
  try {
    const url = new URL(request.url);
    const q = url.searchParams.get("q")?.trim() ?? "";
    const max = url.searchParams.get("max");
    const filters: Filter[] = [];
    if (max !== null) {
      if (!/^[0-9]+$/.test(max)) fail({ code: "bad_max", status: 400, message: `max must be whole cents, got '${max}'.`, fix: "Use ?max=2000." });
      filters.push({ field: "price", range: { max: Number(max) } });
    }
    const found = q === ""
      ? sortItems(listings, [{ field: "name" }])
      : searchProducts(listings, q, { fields: ["name", "slug"], weights: { name: 2 } }).map((hit) => hit.item); // best first
    const { limit, cursor } = pageParams(url, { maxLimit: 50 });
    const page = paginate(filterItems(found, filters), { limit, ...(cursor === undefined ? {} : { cursor }), keyOf: (item) => item.slug });
    return json({ items: page.items, nextCursor: page.nextCursor ?? null, total: page.total });
  } catch (error) {
    return errorResponse(error);
  }
};
