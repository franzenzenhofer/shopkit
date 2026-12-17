import { fail } from "../errors/index.ts";

export interface RobotsInput {
  /** Paths crawlers may fetch inside a disallowed area ("/shop/public/"). */
  readonly allow?: readonly string[];
  /** Paths crawlers must not fetch ("/cart", "/checkout/"). */
  readonly disallow?: readonly string[];
  /** Absolute sitemap URL(s). */
  readonly sitemap?: string | readonly string[];
  /** Crawler the group applies to. Default "*". */
  readonly userAgent?: string;
}

const assertPath = (path: string): string => {
  if (path === "" || !(path.startsWith("/") || path.startsWith("*")) || /[\r\n]/.test(path)) {
    fail({ code: "seo_robots_path", message: `Path "${path}" must start with "/" (or "*") on one line.`,
      fix: 'Write paths like "/cart" or "/*?sort=".', details: { path } });
  }
  return path;
};

const assertSitemap = (url: string): string => {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") return parsed.toString();
  } catch {
    // reported below
  }
  return fail({ code: "seo_robots_sitemap", message: `Sitemap "${url}" is not an absolute http(s) URL.`,
    fix: "Pass the full URL, e.g. https://example.com/sitemap.xml.", details: { url } });
};

/**
 * robots.txt text: one user-agent group with Allow and Disallow lines, then Sitemap lines. With no rules it allows
 * everything (an empty Disallow). Serve it as UTF-8 text at the root of the host.
 */
export const robotsTxt = (input: RobotsInput = {}): string => {
  const agent = input.userAgent ?? "*";
  if (!/^[A-Za-z0-9_*.\/ -]+$/.test(agent)) {
    fail({ code: "seo_robots_agent", message: `User agent "${agent}" is not one crawler name.`, fix: 'Pass a name like "Googlebot" or "*".' });
  }
  const allow = (input.allow ?? []).map((path) => `Allow: ${assertPath(path)}`);
  const disallow = (input.disallow ?? []).map((path) => `Disallow: ${assertPath(path)}`);
  const rules = [...allow, ...disallow];
  const sitemaps = [input.sitemap ?? []].flat().map((url) => `Sitemap: ${assertSitemap(url)}`);
  const group = [`User-agent: ${agent}`, ...(rules.length === 0 ? ["Disallow:"] : rules)];
  return `${[...group, ...(sitemaps.length === 0 ? [] : ["", ...sitemaps])].join("\n")}\n`;
};
