/** FAQ retrieval by simple keyword scoring over entries passed in as data. */
export interface FaqEntry {
  readonly id: string;
  readonly question: string;
  readonly answer: string;
  readonly keywords: readonly string[];
}

export interface FaqHit {
  readonly entry: FaqEntry;
  readonly score: number;
}

const STOP_WORDS = new Set(["the", "a", "an", "is", "are", "do", "does", "i", "my", "me", "to", "of", "and", "or", "how",
  "what", "can", "for", "in", "on", "it", "you", "we", "with", "this", "that", "be", "have", "has"]);

const QUESTION_WEIGHT = 2;
const KEYWORD_WEIGHT = 3;
const ANSWER_WEIGHT = 1;

/** Lower-case words of 2+ letters or digits without stop words. */
export const tokenize = (text: string): readonly string[] =>
  (text.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? []).filter((w) => !STOP_WORDS.has(w));

const stem = (word: string): string => (word.length > 4 ? word.replace(/(ing|ed|es|s)$/, "") : word);

const countHits = (queryStems: ReadonlySet<string>, text: string): number =>
  Array.from(new Set(tokenize(text).map(stem))).filter((w) => queryStems.has(w)).length;

/** Entries with score > 0, best first (ties keep the input order), at most `limit`. */
export const searchFaq = (entries: readonly FaqEntry[], query: string, limit = 3): readonly FaqHit[] => {
  const queryStems = new Set(tokenize(query).map(stem));
  return entries
    .map((entry, index) => ({ entry, index, score: QUESTION_WEIGHT * countHits(queryStems, entry.question) +
      KEYWORD_WEIGHT * countHits(queryStems, entry.keywords.join(" ")) + ANSWER_WEIGHT * countHits(queryStems, entry.answer) }))
    .filter((hit) => hit.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, limit)
    .map(({ entry, score }) => ({ entry, score }));
};
