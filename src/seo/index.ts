export { canonicalUrl, type CanonicalOptions } from "./canonical.ts";
export { breadcrumbJsonLd, organizationJsonLd, type Crumb, type OrganizationInput } from "./entities.ts";
export {
  AVAILABILITY, priceString, productJsonLd, toJsonLdString, type Availability, type ItemCondition, type JsonLd,
  type OfferInfo, type ProductInfo, type ProductJsonLdInput, type RatingInfo,
} from "./jsonld.ts";
export { robotsTxt, type RobotsInput } from "./robots.ts";
export {
  escapeXml, SITEMAP_MAX_BYTES, SITEMAP_MAX_URLS, sitemapXml, splitSitemapUrls, type SitemapUrl,
} from "./sitemap.ts";
export { slugify, type SlugOptions } from "./slug.ts";
