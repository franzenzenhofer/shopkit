# seo

Plain data and text for search engines: slugs, schema.org JSON-LD, sitemap.xml, robots.txt, canonical URLs.
No HTML rendering. Put the JSON from `toJsonLdString` inside `<script type="application/ld+json">` yourself.

```ts
import { slugify, productJsonLd, sitemapXml, robotsTxt, canonicalUrl } from "@franzai/shopkit/seo";
```

## Exports

- `slugify(text, { maxLength? })` -> `"suesse-aepfel-and-oel"`. German umlauts and ss, other accents stripped, dashes
  deduped, cut at a dash (default 80). Throws `seo_empty_slug` if nothing is left.
- `productJsonLd({ product, offer, brand, url, images, rating? })` -> Product + Offer. `product`: `{ name, description?,
  sku?, mpn?, gtin?, category?, color? }` (GTIN check digit verified, property `gtin8/12/13/14` chosen by length).
  `offer`: `{ priceCents, currency, availability, priceValidUntil?, itemCondition?, shippingDetails?,
  hasMerchantReturnPolicy? }`. Price is a string with "." ("119.99"), availability a full `https://schema.org/InStock`
  URL. Images and the product URL must be absolute; price above 0 (merchant listings). `rating`: `{ value, count }`
  only for real customer ratings. Two-decimal currencies only.
- `toJsonLdString(data)` -> JSON with `<` escaped, safe inside a script tag. `priceString(cents)`, `AVAILABILITY`.
- `breadcrumbJsonLd([{ name, url }, ...])` -> BreadcrumbList, positions from 1.
- `organizationJsonLd({ name, url, logo?, sameAs?, email?, telephone?, vatId?, address? })`.
- `sitemapXml([{ loc, lastmod? }])` -> XML, escaped, UTF-8. At most 50,000 URLs and 50 MB per file (`seo_sitemap_too_many`);
  `splitSitemapUrls(urls)` chunks a long list. Google ignores priority and changefreq, so they are not offered.
  `escapeXml`, `SITEMAP_MAX_URLS`, `SITEMAP_MAX_BYTES`.
- `robotsTxt({ allow?, disallow?, sitemap?, userAgent? })` -> text ending in a newline.
- `canonicalUrl(base, path, { keepParams? })` -> absolute https URL, no fragment, only listed params (sorted).

## Sources (read for this module)

- Product snippet: https://developers.google.com/search/docs/appearance/structured-data/product-snippet
- Merchant listing: https://developers.google.com/search/docs/appearance/structured-data/merchant-listing
- Sitemaps: https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap
- robots.txt: https://developers.google.com/search/docs/crawling-indexing/robots/create-robots-txt
- Canonical URLs: https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls

Always validate your final page with Google's Rich Results Test: https://search.google.com/test/rich-results

Checked on 2026-12-16: a page with `productJsonLd` output (name, image, description, sku, mpn, gtin13, brand, offer with
price string, currency, availability, priceValidUntil, itemCondition, aggregateRating) gave 3 valid items in the Rich
Results Test: Product snippets, Merchant listings, Review snippets. Merchant listings named only optional fields as
missing: `validFrom`, `hasMerchantReturnPolicy`, `shippingDetails`. Pass the last two in for full merchant listings.

## Error codes

`seo_empty_slug`, `seo_bad_max_length`, `seo_jsonld_invalid`, `seo_sitemap_loc`, `seo_sitemap_lastmod`,
`seo_sitemap_too_many`, `seo_sitemap_too_big`, `seo_robots_path`, `seo_robots_sitemap`, `seo_canonical_foreign_host`.
