import { fail } from "../errors/index.ts";

export interface CanonicalOptions {
  /** Query parameters that change the content (page, variant, ...) and stay. All others are dropped (utm_*, gclid, ...). */
  readonly keepParams?: readonly string[];
}

/**
 * Canonical URL for rel="canonical": absolute, fragment removed, only `keepParams` stay (sorted), host lower-cased,
 * http upgraded to https. `path` may be a path ("/a/b?x=1") or a full URL on the same host. Trailing slashes are
 * left as given: choose one style per site and redirect the other.
 */
export const canonicalUrl = (base: string, path: string, options: CanonicalOptions = {}): string => {
  const baseUrl = new URL(base);
  const url = new URL(path, baseUrl);
  if (url.host !== baseUrl.host) {
    fail({ code: "seo_canonical_foreign_host", message: `${url.host} is not the base host ${baseUrl.host}.`,
      fix: "Pass a path, or a URL on the same host as base.", details: { base, path } });
  }
  if (url.protocol === "http:") url.protocol = "https:";
  const keep = new Set(options.keepParams ?? []);
  const kept = [...url.searchParams.entries()].filter(([key]) => keep.has(key))
    .sort(([a, x], [b, y]) => (a === b ? x.localeCompare(y) : a.localeCompare(b)));
  url.search = "";
  kept.forEach(([key, value]) => url.searchParams.append(key, value));
  url.hash = "";
  return url.toString();
};
