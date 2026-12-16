/** EU VAT id format validation. Format only: it does not prove the number is registered (that is the VIES service). */
import { invalid, notText, valid, type Validation } from "./result.ts";

/** Number part (after the 2-letter prefix) per prefix. Greece uses "EL", Northern Ireland "XI". */
export const VAT_PATTERNS: Readonly<Record<string, RegExp>> = {
  AT: /^U\d{8}$/, BE: /^[01]\d{9}$/, BG: /^\d{9,10}$/, CY: /^\d{8}[A-Z]$/, CZ: /^\d{8,10}$/, DE: /^\d{9}$/,
  DK: /^\d{8}$/, EE: /^\d{9}$/, EL: /^\d{9}$/, ES: /^[A-Z0-9]\d{7}[A-Z0-9]$/, FI: /^\d{8}$/, FR: /^[A-Z0-9]{2}\d{9}$/,
  HR: /^\d{11}$/, HU: /^\d{8}$/, IE: /^(?:\d{7}[A-W][A-IW]?|\d[A-Z+*]\d{5}[A-W])$/, IT: /^\d{11}$/, LT: /^(?:\d{9}|\d{12})$/,
  LU: /^\d{8}$/, LV: /^\d{11}$/, MT: /^\d{8}$/, NL: /^\d{9}B\d{2}$/, PL: /^\d{10}$/, PT: /^\d{9}$/, RO: /^\d{2,10}$/,
  SE: /^\d{12}$/, SI: /^\d{8}$/, SK: /^\d{10}$/, XI: /^(?:\d{9}|\d{12}|GD\d{3}|HA\d{3})$/,
};

export interface VatOptions {
  /** When set, the id must belong to this ISO country ("GR" is read as the VAT prefix "EL"). */
  readonly country?: string;
}

const toVatPrefix = (country: string): string => (country.toUpperCase() === "GR" ? "EL" : country.toUpperCase());

/** Strips spaces, dots, dashes and slashes and uppercases. A Greek "GR" prefix is normalized to "EL". */
const compactVat = (input: string): string => {
  const compact = input.replace(/[\s.\-/]/g, "").toUpperCase();
  return compact.startsWith("GR") ? `EL${compact.slice(2)}` : compact;
};

/** "ATU 13585627" -> "ATU13585627". Checks prefix, length and character classes per country, nothing more. */
export const validateVatId = (input: unknown, options: VatOptions = {}): Validation<string> => {
  if (typeof input !== "string") return notText("vat id");
  const compact = compactVat(input);
  const prefix = compact.slice(0, 2);
  const pattern = VAT_PATTERNS[prefix];
  if (pattern === undefined) {
    return invalid("checkout_vat_country_unknown", `"${input}" does not start with an EU VAT prefix.`,
      `Start the VAT id with the country prefix, for example ATU13585627 (supported: ${Object.keys(VAT_PATTERNS).join(", ")}).`);
  }
  if (options.country !== undefined && toVatPrefix(options.country) !== prefix) {
    return invalid("checkout_vat_country_mismatch", `The VAT id starts with ${prefix} but the country is ${options.country}.`,
      "Use a VAT id from the same country as the address, or change the country.");
  }
  if (!pattern.test(compact.slice(2))) {
    return invalid("checkout_vat_invalid", `"${input}" does not match the ${prefix} VAT id format.`,
      `Check the digits and letters; the ${prefix} format is ${pattern.source}.`);
  }
  return valid(compact);
};
