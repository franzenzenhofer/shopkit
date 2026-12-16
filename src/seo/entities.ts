import { fail } from "../errors/index.ts";
import type { JsonLd } from "./jsonld.ts";

export interface Crumb {
  readonly name: string;
  /** Absolute URL of the page. */
  readonly url: string;
}

export interface OrganizationInput {
  readonly name: string;
  readonly url: string;
  readonly logo?: string;
  /** Profile URLs of the same organization (social networks, registers). */
  readonly sameAs?: readonly string[];
  readonly email?: string;
  readonly telephone?: string;
  readonly vatId?: string;
  readonly address?: {
    readonly street: string;
    readonly postalCode: string;
    readonly locality: string;
    /** ISO 3166-1 alpha-2, e.g. "AT". */
    readonly country: string;
  };
}

const absolute = (field: string, value: string): string => {
  if (!/^https?:\/\//i.test(value) || !URL.canParse(value)) {
    fail({ code: "seo_jsonld_invalid", message: `${field}: "${value}" is not an absolute URL.`, fix: "Pass the full https URL.", details: { field } });
  }
  return value;
};

/** schema.org BreadcrumbList: items in order from the home page to the current page; positions start at 1. */
export const breadcrumbJsonLd = (crumbs: readonly Crumb[]): JsonLd => {
  if (crumbs.length === 0) {
    fail({ code: "seo_jsonld_invalid", message: "breadcrumbs: needs at least one item.", fix: "Pass [{ name, url }, ...].", details: { field: "crumbs" } });
  }
  return { "@context": "https://schema.org", "@type": "BreadcrumbList",
    itemListElement: crumbs.map((crumb, index) => ({ "@type": "ListItem", position: index + 1, name: crumb.name,
      item: absolute(`crumbs[${index}].url`, crumb.url) })) };
};

/** schema.org Organization (name, url, logo, sameAs, contact, address, vatID) for the home page or the about page. */
export const organizationJsonLd = (input: OrganizationInput): JsonLd => {
  const { address } = input;
  return { "@context": "https://schema.org", "@type": "Organization", name: input.name, url: absolute("url", input.url),
    ...(input.logo === undefined ? {} : { logo: absolute("logo", input.logo) }),
    ...(input.sameAs === undefined ? {} : { sameAs: input.sameAs.map((link, index) => absolute(`sameAs[${index}]`, link)) }),
    ...(input.email === undefined ? {} : { email: input.email }),
    ...(input.telephone === undefined ? {} : { telephone: input.telephone }),
    ...(input.vatId === undefined ? {} : { vatID: input.vatId }),
    ...(address === undefined ? {} : { address: { "@type": "PostalAddress", streetAddress: address.street,
      postalCode: address.postalCode, addressLocality: address.locality, addressCountry: address.country } }) };
};
