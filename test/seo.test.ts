import { describe, expect, it } from "vitest";
import { isKitError } from "../src/errors/index.ts";
import {
  breadcrumbJsonLd, canonicalUrl, organizationJsonLd, priceString, productJsonLd, robotsTxt, sitemapXml, slugify,
  splitSitemapUrls, toJsonLdString,
} from "../src/seo/index.ts";

const codeOf = (run: () => unknown): string => {
  try {
    run();
  } catch (error) {
    if (isKitError(error)) return error.code;
    throw error;
  }
  return "no error";
};

describe("slugify", () => {
  it("transliterates and dedupes", () => {
    expect(slugify("Süße Äpfel & Öl - Größe 5!")).toBe("suesse-aepfel-and-oel-groesse-5");
    expect(slugify("  Crème brûlée -- Ñandú  ")).toBe("creme-brulee-nandu");
    expect(slugify("Straße___Weiß")).toBe("strasse-weiss");
  });

  it("cuts at max length on a dash and fails when empty", () => {
    expect(slugify("alpha beta gamma delta", { maxLength: 12 })).toBe("alpha-beta");
    expect(slugify("abcdefghij", { maxLength: 4 })).toBe("abcd");
    expect(slugify("alpha beta", { maxLength: 5 })).toBe("alpha");
    expect(codeOf(() => slugify("!!! ???"))).toBe("seo_empty_slug");
    expect(codeOf(() => slugify("a", { maxLength: 0 }))).toBe("seo_bad_max_length");
  });
});

const input = {
  product: { name: "Tea set", description: "Two cups and a pot.", sku: "TEA-1", gtin: "4006381333931", mpn: "T-100" },
  offer: { priceCents: 11_999, currency: "EUR", availability: "InStock" as const, priceValidUntil: "2027-12-31", itemCondition: "NewCondition" as const },
  brand: "Example Brand", url: "https://example.com/p/tea-set", images: ["https://example.com/img/tea-1x1.jpg", "https://example.com/img/tea-4x3.jpg"],
};

describe("productJsonLd", () => {
  it("builds Product + Offer with string price and availability URL", () => {
    const data = productJsonLd({ ...input, rating: { value: 4.5, count: 12 } });
    expect(data).toMatchObject({ "@context": "https://schema.org", "@type": "Product", name: "Tea set", gtin13: "4006381333931",
      brand: { "@type": "Brand", name: "Example Brand" },
      offers: { "@type": "Offer", price: "119.99", priceCurrency: "EUR", availability: "https://schema.org/InStock",
        itemCondition: "https://schema.org/NewCondition", url: "https://example.com/p/tea-set" },
      aggregateRating: { ratingValue: 4.5, reviewCount: 12 } });
    expect(priceString(5)).toBe("0.05");
  });

  it("rejects invalid values", () => {
    expect(codeOf(() => productJsonLd({ ...input, images: [] }))).toBe("seo_jsonld_invalid");
    expect(codeOf(() => productJsonLd({ ...input, url: "/p/tea" }))).toBe("seo_jsonld_invalid");
    expect(codeOf(() => productJsonLd({ ...input, product: { ...input.product, gtin: "4006381333932" } }))).toBe("seo_jsonld_invalid");
    expect(codeOf(() => productJsonLd({ ...input, offer: { ...input.offer, priceCents: 0 } }))).toBe("seo_jsonld_invalid");
    expect(codeOf(() => productJsonLd({ ...input, rating: { value: 6, count: 3 } }))).toBe("seo_jsonld_invalid");
  });

  it("escapes < for script tags", () => {
    const text = toJsonLdString(productJsonLd({ ...input, product: { name: "</script><b>" } }));
    expect(text).not.toContain("<");
    expect(JSON.parse(text).name).toBe("</script><b>");
  });
});

describe("breadcrumbJsonLd and organizationJsonLd", () => {
  it("numbers breadcrumb items from 1", () => {
    const data = breadcrumbJsonLd([{ name: "Home", url: "https://example.com/" }, { name: "Tea", url: "https://example.com/tea" }]);
    expect(data).toMatchObject({ "@type": "BreadcrumbList" });
    expect(data["itemListElement"]).toEqual([
      { "@type": "ListItem", position: 1, name: "Home", item: "https://example.com/" },
      { "@type": "ListItem", position: 2, name: "Tea", item: "https://example.com/tea" },
    ]);
    expect(codeOf(() => breadcrumbJsonLd([]))).toBe("seo_jsonld_invalid");
  });

  it("builds an organization", () => {
    const data = organizationJsonLd({ name: "Example Shop GmbH", url: "https://example.com", logo: "https://example.com/logo.png",
      sameAs: ["https://example.org/example-shop"], vatId: "ATU12345678",
      address: { street: "Musterweg 1", postalCode: "1010", locality: "Wien", country: "AT" } });
    expect(data).toMatchObject({ "@type": "Organization", vatID: "ATU12345678",
      address: { "@type": "PostalAddress", addressCountry: "AT" }, sameAs: ["https://example.org/example-shop"] });
    expect(codeOf(() => organizationJsonLd({ name: "x", url: "example.com" }))).toBe("seo_jsonld_invalid");
  });
});

describe("sitemapXml", () => {
  it("escapes values and writes lastmod", () => {
    const xml = sitemapXml([{ loc: "https://example.com/a?x=1&y=<2>", lastmod: "2026-03-01" },
      { loc: "https://example.com/b", lastmod: "2026-03-01T10:00:00+01:00" }, { loc: "https://example.com/c" }]);
    expect(xml).toContain("<loc>https://example.com/a?x=1&amp;y=&lt;2&gt;</loc><lastmod>2026-03-01</lastmod>");
    expect(xml).toContain("<url><loc>https://example.com/c</loc></url>");
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">')).toBe(true);
  });

  it("enforces the 50,000 URL limit and validates entries", () => {
    const many = Array.from({ length: 50_001 }, (_, index) => ({ loc: `https://example.com/p/${index}` }));
    expect(sitemapXml(many.slice(0, 50_000)).match(/<url>/g)).toHaveLength(50_000);
    expect(codeOf(() => sitemapXml(many))).toBe("seo_sitemap_too_many");
    expect(splitSitemapUrls(many).map((chunk) => chunk.length)).toEqual([50_000, 1]);
    expect(codeOf(() => sitemapXml([{ loc: "/relative" }]))).toBe("seo_sitemap_loc");
    expect(codeOf(() => sitemapXml([{ loc: "https://example.com/", lastmod: "01.03.2026" }]))).toBe("seo_sitemap_lastmod");
    expect(codeOf(() => sitemapXml([{ loc: "https://example.com/", lastmod: "2026-03-01T10:00:00" }]))).toBe("seo_sitemap_lastmod");
  });
});

describe("robotsTxt", () => {
  it("writes groups and sitemaps", () => {
    expect(robotsTxt({ allow: ["/cart/help"], disallow: ["/cart", "/checkout/"], sitemap: "https://example.com/sitemap.xml" })).toBe(
      "User-agent: *\nAllow: /cart/help\nDisallow: /cart\nDisallow: /checkout/\n\nSitemap: https://example.com/sitemap.xml\n");
    expect(robotsTxt()).toBe("User-agent: *\nDisallow:\n");
    expect(codeOf(() => robotsTxt({ disallow: ["cart"] }))).toBe("seo_robots_path");
    expect(codeOf(() => robotsTxt({ sitemap: "/sitemap.xml" }))).toBe("seo_robots_sitemap");
  });
});

describe("canonicalUrl", () => {
  it("drops tracking params and fragments, keeps listed params sorted", () => {
    expect(canonicalUrl("https://example.com", "/tea?utm_source=x&page=2&color=red#reviews", { keepParams: ["page", "color"] }))
      .toBe("https://example.com/tea?color=red&page=2");
    expect(canonicalUrl("https://Example.com/", "/tea?gclid=abc")).toBe("https://example.com/tea");
    expect(canonicalUrl("http://example.com", "https://example.com/tea/")).toBe("https://example.com/tea/");
    expect(canonicalUrl("http://example.com", "/")).toBe("https://example.com/");
    expect(codeOf(() => canonicalUrl("https://example.com", "https://example.org/x"))).toBe("seo_canonical_foreign_host");
  });
});
