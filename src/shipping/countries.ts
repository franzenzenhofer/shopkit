/** Country and zone data. Zones are plain data: copy the array, edit it, pass your own to `zoneOf` and `quoteShipping`. */
import { fail } from "../errors/index.ts";

/** The 27 EU member states as ISO 3166-1 alpha-2 codes (Greece is "GR" here; VAT ids use "EL", see checkout). */
export const EU_COUNTRIES: readonly string[] = [
  "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE",
  "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE",
];

export interface Zone {
  readonly id: string;
  readonly label: string;
  /** ISO country codes in this zone, or "*" for every country not claimed by an earlier zone. */
  readonly countries: readonly string[] | "*";
}

/** Zones are checked in order: the first zone naming the country wins; "*" catches the rest. */
export const zones: readonly Zone[] = [
  { id: "AT", label: "Austria", countries: ["AT"] },
  { id: "DE", label: "Germany", countries: ["DE"] },
  { id: "CH", label: "Switzerland", countries: ["CH"] },
  { id: "EU", label: "Rest of the EU", countries: EU_COUNTRIES.filter((code) => code !== "AT" && code !== "DE") },
  { id: "WORLD", label: "Rest of the world", countries: "*" },
];

const COUNTRY_PATTERN = /^[A-Z]{2}$/;

/** True when the code is an EU member state (case-insensitive). */
export const isEuCountry = (country: string): boolean => EU_COUNTRIES.includes(country.trim().toUpperCase());

/** Uppercases and checks an ISO alpha-2 code, throws `shipping_bad_country` otherwise. */
export const normalizeCountry = (country: string): string => {
  const code = country.trim().toUpperCase();
  if (COUNTRY_PATTERN.test(code)) return code;
  return fail({ code: "shipping_bad_country", message: `"${country}" is not a two-letter country code.`,
    fix: 'Pass an ISO 3166-1 alpha-2 code such as "AT", "DE" or "CH".', details: { country } });
};

/** The zone a country belongs to. Throws `shipping_no_zone` when no zone claims it (add a "*" zone to avoid that). */
export const zoneOf = (country: string, zoneList: readonly Zone[] = zones): Zone => {
  const code = normalizeCountry(country);
  const named = zoneList.find((zone) => zone.countries !== "*" && zone.countries.includes(code));
  const found = named ?? zoneList.find((zone) => zone.countries === "*");
  if (found !== undefined) return found;
  return fail({ code: "shipping_no_zone", message: `No shipping zone contains ${code}.`,
    fix: 'Add the country to a zone or add a catch-all zone with countries: "*".', details: { country: code } });
};
