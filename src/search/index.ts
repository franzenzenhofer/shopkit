/**
 * Text search over plain objects: normalizing (umlauts, accents), word matching with prefixes and one typo, filters,
 * sorting and cursor pagination. No index and no storage: it works on the array you pass in.
 */
export { editDistance, normalizeText, textForms, tokenize, type NormalizeOptions } from "./text.ts";
export {
  searchProducts, MIN_TYPO_LENGTH, SCORE_EXACT, SCORE_PREFIX, SCORE_TYPO, type SearchHit, type SearchOptions,
} from "./find.ts";
export { filterItems, sortItems, type Filter, type SortKey } from "./filter.ts";
export { paginate, MAX_PAGE_SIZE, type Page, type PageOptions } from "./paginate.ts";
