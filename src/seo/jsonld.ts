import { fail } from "../errors/index.ts";
import { assertCents, type Cents } from "../money/index.ts";

export type JsonLd = Readonly<Record<string, unknown>>;

export const AVAILABILITY = ["BackOrder", "Discontinued", "InStock", "InStoreOnly", "LimitedAvailability", "OnlineOnly",
  "OutOfStock", "PreOrder", "PreSale", "SoldOut"] as const;
export type Availability = (typeof AVAILABILITY)[number];
export type ItemCondition = "NewCondition" | "RefurbishedCondition" | "UsedCondition";

export interface ProductInfo {
  readonly name: string;
  readonly description?: string;
  readonly sku?: string;
  readonly mpn?: string;
  /** GTIN-8, 12, 13 or 14 digits (EAN/UPC); the check digit is verified. */
  readonly gtin?: string;
  readonly category?: string;
  readonly color?: string;
}

export interface OfferInfo {
  /** Price including VAT in cents; must be above 0 for merchant listings. Two-decimal currencies only. */
  readonly priceCents: Cents;
  /** ISO 4217 code ("EUR"). */
  readonly currency: string;
  readonly availability: Availability;
  /** "2026-12-31". A past date can hide the rich result. */
  readonly priceValidUntil?: string;
  readonly itemCondition?: ItemCondition;
  /** OfferShippingDetails object(s) as schema.org JSON, passed through. */
  readonly shippingDetails?: JsonLd | readonly JsonLd[];
  /** MerchantReturnPolicy object as schema.org JSON, passed through. */
  readonly hasMerchantReturnPolicy?: JsonLd;
}

export interface RatingInfo {
  readonly value: number;
  readonly count: number;
  readonly best?: number;
  readonly worst?: number;
}

export interface ProductJsonLdInput {
  readonly product: ProductInfo;
  readonly offer: OfferInfo;
  readonly brand: string;
  /** Absolute URL of the product page. */
  readonly url: string;
  /** Absolute image URLs, at least one. */
  readonly images: readonly string[];
  readonly rating?: RatingInfo;
}

const invalid = (field: string, message: string, fix: string): never =>
  fail({ code: "seo_jsonld_invalid", message: `${field}: ${message}`, fix, details: { field } });

const assertAbsolute = (field: string, value: string): string => {
  if (!/^https?:\/\//i.test(value) || !URL.canParse(value)) invalid(field, `"${value}" is not an absolute URL.`, "Pass the full https URL.");
  return value;
};

/** 11999 -> "119.99": Google wants a number with "." as decimal separator; a string avoids float output. */
export const priceString = (cents: Cents): string => `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;

const gtinChecks = (digits: string): boolean => {
  const body = [...digits.slice(0, -1)].reverse().reduce((sum, digit, index) => sum + Number(digit) * (index % 2 === 0 ? 3 : 1), 0);
  return (10 - (body % 10)) % 10 === Number(digits.slice(-1));
};

const gtinProperty = (gtin: string): Record<string, string> => {
  const digits = gtin.replace(/[\s-]/g, "");
  if (![8, 12, 13, 14].includes(digits.length) || !/^\d+$/.test(digits) || !gtinChecks(digits)) {
    invalid("product.gtin", `"${gtin}" is not a valid GTIN-8/12/13/14.`, "Pass the digits printed under the barcode.");
  }
  return { [`gtin${digits.length}`]: digits };
};

const offerJsonLd = (offer: OfferInfo, url: string): JsonLd => {
  assertCents(offer.priceCents, "offer.priceCents");
  if (offer.priceCents < 1) invalid("offer.priceCents", "must be above 0 for merchant listings.", "Pass a price in cents of 1 or more.");
  if (!/^[A-Z]{3}$/.test(offer.currency)) invalid("offer.currency", `"${offer.currency}" is not an ISO 4217 code.`, 'Pass e.g. "EUR".');
  if (!AVAILABILITY.includes(offer.availability)) invalid("offer.availability", `"${String(offer.availability)}" is unknown.`, `Use one of ${AVAILABILITY.join(", ")}.`);
  return { "@type": "Offer", url, price: priceString(offer.priceCents), priceCurrency: offer.currency,
    availability: `https://schema.org/${offer.availability}`,
    ...(offer.priceValidUntil === undefined ? {} : { priceValidUntil: offer.priceValidUntil }),
    ...(offer.itemCondition === undefined ? {} : { itemCondition: `https://schema.org/${offer.itemCondition}` }),
    ...(offer.shippingDetails === undefined ? {} : { shippingDetails: offer.shippingDetails }),
    ...(offer.hasMerchantReturnPolicy === undefined ? {} : { hasMerchantReturnPolicy: offer.hasMerchantReturnPolicy }) };
};

const ratingJsonLd = (rating: RatingInfo): JsonLd => {
  if (!(rating.value >= (rating.worst ?? 1) && rating.value <= (rating.best ?? 5)) || !Number.isInteger(rating.count) || rating.count < 1) {
    invalid("rating", "needs a value inside the scale and a review count of 1 or more.", "Only mark up ratings real customers gave.");
  }
  return { "@type": "AggregateRating", ratingValue: rating.value, reviewCount: rating.count,
    ...(rating.best === undefined ? {} : { bestRating: rating.best }), ...(rating.worst === undefined ? {} : { worstRating: rating.worst }) };
};

/**
 * schema.org Product with one Offer, following Google's product snippet and merchant listing documentation:
 * name, image, offers (price as string, priceCurrency, availability as schema.org URL), brand, sku/gtin/mpn,
 * description, optional aggregateRating. Throws `seo_jsonld_invalid` for missing or malformed values.
 */
export const productJsonLd = (input: ProductJsonLdInput): JsonLd => {
  const { product, offer, brand, url, images, rating } = input;
  if (product.name.trim() === "") invalid("product.name", "is required.", "Pass the product name.");
  if (images.length === 0) invalid("images", "needs at least one image URL.", "Pass one or more absolute image URLs.");
  if (brand.trim() === "") invalid("brand", "is required.", "Pass the brand name.");
  return { "@context": "https://schema.org", "@type": "Product", name: product.name,
    image: images.map((image, index) => assertAbsolute(`images[${index}]`, image)),
    ...(product.description === undefined ? {} : { description: product.description }),
    ...(product.sku === undefined ? {} : { sku: product.sku }), ...(product.mpn === undefined ? {} : { mpn: product.mpn }),
    ...(product.gtin === undefined ? {} : gtinProperty(product.gtin)),
    ...(product.category === undefined ? {} : { category: product.category }),
    ...(product.color === undefined ? {} : { color: product.color }),
    brand: { "@type": "Brand", name: brand }, offers: offerJsonLd(offer, assertAbsolute("url", url)),
    ...(rating === undefined ? {} : { aggregateRating: ratingJsonLd(rating) }) };
};

/** JSON text safe inside a script tag: "<" becomes \u003c so product text can never close the tag. */
export const toJsonLdString = (data: JsonLd): string => JSON.stringify(data).replace(/</g, "\\u003c");
