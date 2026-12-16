/** Address object validation with per-field errors. */
import { tidy, valid, invalid, type FieldError, type Validation } from "./result.ts";
import { validatePostcode } from "./contact.ts";

export interface AddressInput {
  readonly name?: unknown;
  readonly company?: unknown;
  readonly line1?: unknown;
  readonly line2?: unknown;
  readonly postcode?: unknown;
  readonly city?: unknown;
  /** ISO 3166-1 alpha-2 country code. */
  readonly country?: unknown;
}

export interface Address {
  readonly name: string;
  readonly company?: string;
  readonly line1: string;
  readonly line2?: string;
  readonly postcode: string;
  readonly city: string;
  readonly country: string;
}

export interface AddressOptions {
  /** Countries accepted for delivery, ISO codes. Default: any two-letter code. */
  readonly allowedCountries?: readonly string[];
}

const required = (field: string, value: unknown): Validation<string> => {
  if (typeof value === "string" && tidy(value) !== "") return valid(tidy(value));
  return invalid("checkout_required", `${field} is required.`, `Fill in ${field}.`);
};

const optional = (value: unknown): string | undefined => (typeof value === "string" && tidy(value) !== "" ? tidy(value) : undefined);

const checkCountry = (value: unknown, allowed: readonly string[] | undefined): Validation<string> => {
  const found = required("country", value);
  if (!found.ok) return found;
  const code = found.value.toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) {
    return invalid("checkout_country_invalid", `"${found.value}" is not a country code.`, 'Use a two-letter ISO code such as "AT".');
  }
  if (allowed !== undefined && !allowed.includes(code)) {
    return invalid("checkout_country_not_served", `We do not deliver to ${code}.`, `Choose one of: ${allowed.join(", ")}.`);
  }
  return valid(code);
};

const checkPostcode = (value: unknown, country: string): Validation<string> => {
  const result = validatePostcode(value, { country });
  if (result.ok || result.error.code !== "checkout_postcode_country_unsupported") return result;
  return required("postcode", value);
};

/**
 * Validates and normalizes a postal address. name, line1, postcode, city and country are required; AT, DE and CH
 * postcodes are checked by pattern, other countries only need a non-empty postcode. Collects every field error.
 */
export const validateAddress = (input: AddressInput, options: AddressOptions = {}): Validation<Address> => {
  const country = checkCountry(input.country, options.allowedCountries);
  const checks: Record<string, Validation<string>> = {
    name: required("name", input.name), line1: required("line1", input.line1), city: required("city", input.city),
    country,
    postcode: country.ok ? checkPostcode(input.postcode, country.value) : required("postcode", input.postcode),
  };
  const errors: Record<string, FieldError> = {};
  for (const [field, result] of Object.entries(checks)) if (!result.ok) errors[field] = result.error;
  if (Object.keys(errors).length > 0) {
    return { ok: false, error: { code: "checkout_address_invalid", message: `Address problems: ${Object.keys(errors).join(", ")}.`,
      fix: "Fix the listed fields; each has its own fix.", fields: errors } };
  }
  const pick = (field: string): string => (checks[field] as { value: string }).value;
  const company = optional(input.company);
  const line2 = optional(input.line2);
  return valid({ name: pick("name"), ...(company === undefined ? {} : { company }), line1: pick("line1"),
    ...(line2 === undefined ? {} : { line2 }), postcode: pick("postcode"), city: pick("city"), country: pick("country") });
};
