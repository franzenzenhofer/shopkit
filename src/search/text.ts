export interface NormalizeOptions {
  /** German spelling: ä -> ae, ö -> oe, ü -> ue (default: ä -> a). ß is always ss. */
  readonly transliterate?: boolean;
}

const TRANSLITERATION: Readonly<Record<string, string>> = { "ä": "ae", "ö": "oe", "ü": "ue", "æ": "ae", "œ": "oe", "ø": "oe" };
const FOLDED: Readonly<Record<string, string>> = { "ø": "o", "đ": "d", "ł": "l" };

/**
 * Lower case, ß -> ss, accents removed: "Müller Straße Café" -> "muller strasse cafe". With `transliterate`
 * umlauts become two letters: "mueller".
 */
export const normalizeText = (text: string, options: NormalizeOptions = {}): string => {
  const table = options.transliterate === true ? TRANSLITERATION : FOLDED;
  const lower = text.toLowerCase().replace(/ß/g, "ss").replace(/[äöüæœøđł]/g, (char) => table[char] ?? FOLDED[char] ?? char);
  return lower.normalize("NFD").replace(/\p{M}/gu, "").replace(/æ/g, "ae").replace(/œ/g, "oe");
};

/** The spellings a text can be searched by: plain folding and German transliteration (equal ones appear once). */
export const textForms = (text: string): readonly string[] =>
  [...new Set([normalizeText(text), normalizeText(text, { transliterate: true })])];

/** Words of a text after normalizing: runs of letters and digits. */
export const tokenize = (text: string, options: NormalizeOptions = {}): readonly string[] =>
  normalizeText(text, options).split(/[^\p{L}\p{N}]+/u).filter((word) => word !== "");

/**
 * Damerau-Levenshtein distance (optimal string alignment): inserts, deletes, substitutions, swapped neighbours. With `max`
 * words whose lengths differ by more are not compared: the result is then just `max + 1`.
 */
export const editDistance = (a: string, b: string, max = Infinity): number => {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const rows: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j += 1) (rows[0] as number[])[j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const row = rows[i] as number[];
      const up = (rows[i - 1] as number[]);
      row[j] = Math.min((up[j] ?? 0) + 1, (row[j - 1] ?? 0) + 1, (up[j - 1] ?? 0) + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        row[j] = Math.min(row[j] ?? 0, ((rows[i - 2] as number[])[j - 2] ?? 0) + 1);
      }
    }
  }
  return (rows[a.length] as number[])[b.length] ?? 0;
};
