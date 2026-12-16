import { fail } from "../errors/index.ts";

/** Limits of one sitemap file (Google and sitemaps.org): 50,000 URLs, 50 MB uncompressed. */
export const SITEMAP_MAX_URLS = 50_000;
export const SITEMAP_MAX_BYTES = 52_428_800;
const MAX_LOC_LENGTH = 2048;
const W3C_DATETIME = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2}))?$/;

export interface SitemapUrl {
  /** Absolute URL. */
  readonly loc: string;
  /** W3C datetime: "2026-03-01" or "2026-03-01T10:00:00+01:00" (a time needs a zone). Only when it is accurate. */
  readonly lastmod?: string;
}

/** Escapes the five XML special characters. */
export const escapeXml = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;")
  .replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

const assertEntry = (entry: SitemapUrl, index: number): void => {
  const isHttp = /^https?:\/\//i.test(entry.loc);
  if (!isHttp || entry.loc.length > MAX_LOC_LENGTH || !URL.canParse(entry.loc)) {
    fail({ code: "seo_sitemap_loc", message: `urls[${index}].loc "${entry.loc}" is not an absolute http(s) URL of at most ${MAX_LOC_LENGTH} characters.`,
      fix: "Pass full URLs such as https://example.com/p/1.", details: { index, loc: entry.loc } });
  }
  if (entry.lastmod !== undefined && !W3C_DATETIME.test(entry.lastmod)) {
    fail({ code: "seo_sitemap_lastmod", message: `urls[${index}].lastmod "${entry.lastmod}" is not a W3C datetime.`,
      fix: 'Use "2026-03-01" or "2026-03-01T10:00:00+01:00" (a time needs a zone).', details: { index, lastmod: entry.lastmod } });
  }
};

/** Splits a long list into chunks that each fit one sitemap file (default 50,000 URLs). */
export const splitSitemapUrls = (urls: readonly SitemapUrl[], size = SITEMAP_MAX_URLS): readonly (readonly SitemapUrl[])[] => {
  const chunks: SitemapUrl[][] = [];
  for (let start = 0; start < urls.length; start += size) chunks.push(urls.slice(start, start + size));
  return chunks;
};

/**
 * sitemap.xml for up to 50,000 URLs with optional lastmod; values are XML-escaped. Throws `seo_sitemap_too_many`
 * above the limit (use `splitSitemapUrls` and a sitemap index) and `seo_sitemap_too_big` above 50 MB. Google ignores
 * priority and changefreq, so they are not offered.
 */
export const sitemapXml = (urls: readonly SitemapUrl[]): string => {
  if (urls.length > SITEMAP_MAX_URLS) {
    fail({ code: "seo_sitemap_too_many", message: `${urls.length} URLs exceed the limit of ${SITEMAP_MAX_URLS} per sitemap.`,
      fix: "Split the list with splitSitemapUrls and publish one sitemap per chunk plus a sitemap index.", details: { count: urls.length } });
  }
  urls.forEach(assertEntry);
  const rows = urls.map((entry) => `  <url><loc>${escapeXml(entry.loc)}</loc>${entry.lastmod === undefined ? "" : `<lastmod>${entry.lastmod}</lastmod>`}</url>`);
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows.join("\n")}${rows.length === 0 ? "" : "\n"}</urlset>\n`;
  const bytes = new TextEncoder().encode(xml).length;
  if (bytes > SITEMAP_MAX_BYTES) {
    fail({ code: "seo_sitemap_too_big", message: `The sitemap is ${bytes} bytes, the limit is ${SITEMAP_MAX_BYTES}.`, fix: "Split the list into more sitemaps." });
  }
  return xml;
};
