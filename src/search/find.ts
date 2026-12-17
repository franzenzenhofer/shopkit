import { fail } from "../errors/index.ts";
import { valuesAt } from "./query.ts";
import { editDistance, textForms, tokenize } from "./text.ts";

export interface SearchOptions {
  /** Paths to search in, e.g. ["name", "tags", "brand.name"]. Required. */
  readonly fields: readonly string[];
  /** Weight per field, default 1. A name hit can count more than a description hit. */
  readonly weights?: Readonly<Record<string, number>>;
  readonly limit?: number;
}

export interface SearchHit<T> {
  readonly item: T;
  readonly score: number;
}

export const SCORE_EXACT = 3;
export const SCORE_PREFIX = 2;
export const SCORE_TYPO = 1;
export const MIN_TYPO_LENGTH = 5;
/** Longer search texts are refused: the work grows with every word and the text comes from a visitor. */
export const MAX_QUERY_LENGTH = 200;

const scoreWord = (queryWord: string, word: string): number => {
  if (word === queryWord) return SCORE_EXACT;
  if (word.startsWith(queryWord)) return SCORE_PREFIX;
  if (queryWord.length >= MIN_TYPO_LENGTH && editDistance(queryWord, word, 1) <= 1) return SCORE_TYPO;
  return 0;
};

/** Words of an item field in every spelling (plain and German transliteration). */
const fieldWords = (item: unknown, path: string): readonly string[] =>
  valuesAt(item, path).flatMap((value) => textForms(String(value)).flatMap((form) => tokenize(form)));

const bestForQuery = (queryForms: readonly string[], words: readonly string[]): number =>
  Math.max(0, ...queryForms.flatMap((form) => words.map((word) => scoreWord(form, word))));

const scoreItem = (item: unknown, queryWords: readonly string[], options: SearchOptions): number => {
  const perField = options.fields.map((path) => ({ words: fieldWords(item, path), weight: options.weights?.[path] ?? 1 }));
  let total = 0;
  for (const queryWord of queryWords) {
    const forms = textForms(queryWord);
    const best = Math.max(0, ...perField.map(({ words, weight }) => bestForQuery(forms, words) * weight));
    if (best === 0) return 0;
    total += best;
  }
  return total;
};

/**
 * Finds items whose fields contain ALL words of the query. A query word matches a field word exactly (3 points),
 * as a prefix (2) or, from 5 letters on, with one typo (1; one insert, delete, change or swap). Points are
 * multiplied by the field weight. Best first; equal scores keep the input order.
 */
export const searchProducts = <T>(items: readonly T[], query: string, options: SearchOptions): readonly SearchHit<T>[] => {
  if (query.length > MAX_QUERY_LENGTH) {
    return fail({ code: "search_query_too_long", message: `The search text is longer than ${MAX_QUERY_LENGTH} characters.`, fix: "Use fewer words." });
  }
  const queryWords = tokenize(query);
  if (queryWords.length === 0) {
    return fail({ code: "search_empty_query", message: "The search text has no words.",
      fix: "Check for an empty query before searching, or show the unfiltered list." });
  }
  if (options.fields.length === 0) {
    return fail({ code: "search_no_fields", message: "searchProducts needs at least one field.", fix: 'Pass fields such as ["name", "tags"].' });
  }
  const hits = items.map((item, index) => ({ item, index, score: scoreItem(item, queryWords, options) }))
    .filter((hit) => hit.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(({ item, score }): SearchHit<T> => ({ item, score }));
  return options.limit === undefined ? hits : hits.slice(0, options.limit);
};
