import { fail } from "../errors/index.ts";

export interface SlugOptions {
  /** Longest slug in characters, cut at a dash where possible. Default 80. */
  readonly maxLength?: number;
}

const DEFAULT_MAX_LENGTH = 80;

const TRANSLITERATION: Readonly<Record<string, string>> = {
  "ä": "ae", "ö": "oe", "ü": "ue", "Ä": "ae", "Ö": "oe", "Ü": "ue", "ß": "ss", "ẞ": "ss",
  "æ": "ae", "Æ": "ae", "œ": "oe", "Œ": "oe", "ø": "o", "Ø": "o", "đ": "d", "Đ": "d", "ł": "l", "Ł": "l",
  "þ": "th", "Þ": "th", "ð": "d", "Ð": "d", "&": " and ",
};

const cutAtDash = (slug: string, maxLength: number): string => {
  if (slug.length <= maxLength) return slug;
  const cut = slug.slice(0, maxLength);
  const lastDash = cut.lastIndexOf("-");
  const keepWhole = slug[maxLength] === "-" || lastDash < maxLength / 2;
  return (keepWhole ? cut : cut.slice(0, lastDash)).replace(/-+$/g, "");
};

/**
 * URL slug: "Süße Äpfel & Birnen!" -> "suesse-aepfel-and-birnen". German umlauts and ß become ae/oe/ue/ss, other
 * accents are stripped, everything that is not a-z or 0-9 becomes one dash. Throws `seo_empty_slug` when nothing is left.
 */
export const slugify = (text: string, options: SlugOptions = {}): string => {
  const maxLength = options.maxLength ?? DEFAULT_MAX_LENGTH;
  if (!Number.isInteger(maxLength) || maxLength < 1) {
    fail({ code: "seo_bad_max_length", message: `maxLength ${String(maxLength)} is not a positive whole number.`, fix: "Pass e.g. 80." });
  }
  const mapped = [...text.normalize("NFC")].map((char) => TRANSLITERATION[char] ?? char).join("");
  const plain = mapped.normalize("NFKD").replace(/\p{M}+/gu, "").toLowerCase();
  const slug = cutAtDash(plain.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""), maxLength);
  if (slug === "") {
    fail({ code: "seo_empty_slug", message: `"${text}" has no letters or digits a slug can keep.`, fix: "Pass text with at least one a-z or 0-9 character, or use the product id." });
  }
  return slug;
};
