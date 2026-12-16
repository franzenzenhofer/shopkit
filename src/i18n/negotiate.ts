/** Accept-Language negotiation (RFC 9110 section 12.5.4 weights, simple prefix matching). */
import { fail } from "../errors/index.ts";

interface Preference {
  readonly tag: string;
  readonly quality: number;
}

const parse = (header: string): readonly Preference[] =>
  header.split(",").map((part, index) => {
    const [tag = "", ...params] = part.trim().split(";");
    const q = params.map((param) => /^\s*q\s*=\s*([\d.]+)\s*$/i.exec(param)).find((match) => match !== null);
    return { tag: tag.trim().toLowerCase(), quality: q === undefined || q === null ? 1 : Number(q[1]), index };
  }).filter((pref) => pref.tag !== "" && Number.isFinite(pref.quality) && pref.quality > 0)
    .sort((a, b) => b.quality - a.quality || a.index - b.index)
    .map(({ tag, quality }) => ({ tag, quality }));

const matchTag = (tag: string, supported: readonly string[]): string | undefined => {
  const exact = supported.find((candidate) => candidate.toLowerCase() === tag);
  if (exact !== undefined) return exact;
  const language = tag.split("-")[0] ?? tag;
  return supported.find((candidate) => candidate.toLowerCase() === language)
    ?? supported.find((candidate) => candidate.toLowerCase().split("-")[0] === language);
};

/**
 * Picks the best supported locale for an Accept-Language header, honouring q weights. "de-AT" matches "de-AT", else
 * "de", else any "de-*". `*` matches the first supported locale. Without a match the result is `fallback`, which defaults
 * to the first entry of `supported`. Throws `i18n_no_supported` when `supported` is empty.
 */
export const negotiateLocale = (acceptLanguage: string | null | undefined, supported: readonly string[], fallback?: string): string => {
  const first = supported[0];
  if (first === undefined) {
    return fail({ code: "i18n_no_supported", message: "negotiateLocale needs at least one supported locale.",
      fix: 'Pass supported locales such as ["de", "en"].' });
  }
  for (const { tag } of parse(acceptLanguage ?? "")) {
    const found = tag === "*" ? first : matchTag(tag, supported);
    if (found !== undefined) return found;
  }
  return fallback ?? first;
};
