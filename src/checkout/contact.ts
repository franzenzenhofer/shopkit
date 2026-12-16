/** Email, phone (E.164) and postcode validators. */
import { invalid, notText, tidy, valid, type Validation } from "./result.ts";

const EMAIL = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
const MAX_EMAIL_LENGTH = 254;
const MAX_LOCAL_LENGTH = 64;

/** Trims and lowercases the whole address (domains are case-insensitive, shops treat the local part so too). */
export const validateEmail = (input: unknown): Validation<string> => {
  if (typeof input !== "string") return notText("email");
  const email = input.trim().toLowerCase();
  const local = email.split("@")[0] ?? "";
  const shapeOk = EMAIL.test(email) && email.length <= MAX_EMAIL_LENGTH && local.length <= MAX_LOCAL_LENGTH
    && !local.startsWith(".") && !local.endsWith(".") && !email.includes("..");
  if (shapeOk) return valid(email);
  return invalid("checkout_email_invalid", `"${input}" is not an email address.`,
    "Ask for an address like name@example.com: one @, a domain with a dot, no spaces.");
};

/** Calling codes for national-number input. Extend by passing your own table as `callingCodes`. */
export const CALLING_CODES: Readonly<Record<string, string>> = {
  AT: "43", DE: "49", CH: "41", LI: "423", BE: "32", BG: "359", HR: "385", CY: "357", CZ: "420", DK: "45", EE: "372",
  FI: "358", FR: "33", GR: "30", HU: "36", IE: "353", IT: "39", LV: "371", LT: "370", LU: "352", MT: "356", NL: "31",
  PL: "48", PT: "351", RO: "40", SK: "421", SI: "386", ES: "34", SE: "46", GB: "44", US: "1", CA: "1",
};

export interface PhoneOptions {
  /** ISO country whose calling code is used for numbers without "+" or "00". Default "AT". */
  readonly defaultCountry?: string;
  readonly callingCodes?: Readonly<Record<string, string>>;
}

const MIN_E164_DIGITS = 8;
const MAX_E164_DIGITS = 15;

const badPhone = (input: string, why: string): Validation<never> =>
  invalid("checkout_phone_invalid", `"${input}" is not a usable phone number: ${why}.`,
    'Ask for the number with country code ("+43 664 1234567") or as a national number ("0664 1234567").');

/**
 * Phone to E.164 ("+436641234567"). Accepts "+43 664 1234567", "0043 664 1234567", "+43 (0)664 1234567" and national
 * numbers with a leading 0 (the default country's calling code is added). Format only, no carrier lookup.
 */
export const validatePhone = (input: unknown, options: PhoneOptions = {}): Validation<string> => {
  if (typeof input !== "string") return notText("phone");
  const { defaultCountry = "AT", callingCodes = CALLING_CODES } = options;
  const text = tidy(input);
  if (!/^\+?[\d\s().\-/]+$/.test(text) || text === "") return badPhone(input, "only digits, spaces and ()-./ are allowed");
  const international = text.startsWith("+") || text.startsWith("00");
  const digits = text.replace(/\(0\)/g, "").replace(/\D/g, "");
  let full = "";
  if (international) full = text.startsWith("+") ? digits : digits.slice(2);
  else {
    const code = callingCodes[defaultCountry.toUpperCase()];
    if (code === undefined) return badPhone(input, `no calling code known for ${defaultCountry}`);
    if (!digits.startsWith("0")) return badPhone(input, "a national number must start with 0 or the number needs a +country code");
    full = code + digits.slice(1);
  }
  if (full.startsWith("0") || full.length < MIN_E164_DIGITS || full.length > MAX_E164_DIGITS) {
    return badPhone(input, `E.164 numbers have ${MIN_E164_DIGITS} to ${MAX_E164_DIGITS} digits and no leading 0`);
  }
  return valid(`+${full}`);
};

const POSTCODES: Readonly<Record<string, { readonly pattern: RegExp; readonly shape: string }>> = {
  AT: { pattern: /^[1-9]\d{3}$/, shape: "4 digits, for example 1010" },
  DE: { pattern: /^\d{5}$/, shape: "5 digits, for example 10115" },
  CH: { pattern: /^[1-9]\d{3}$/, shape: "4 digits, for example 8001" },
};

export interface PostcodeOptions {
  readonly country: string;
}

/** Postcode for AT, DE and CH. Removes spaces and a "AT-" style prefix. Other countries give `checkout_postcode_country_unsupported`. */
export const validatePostcode = (input: unknown, options: PostcodeOptions): Validation<string> => {
  if (typeof input !== "string" && typeof input !== "number") return notText("postcode");
  const country = options.country.trim().toUpperCase();
  const rule = POSTCODES[country];
  if (rule === undefined) {
    return invalid("checkout_postcode_country_unsupported", `No postcode rule for "${options.country}".`,
      "Validate this country yourself or accept any non-empty text for it; the kit knows AT, DE and CH.");
  }
  const code = String(input).replace(/\s+/g, "").replace(new RegExp(`^${country}-?`, "i"), "");
  if (rule.pattern.test(code)) return valid(code);
  return invalid("checkout_postcode_invalid", `"${String(input)}" is not a ${country} postcode.`,
    `A ${country} postcode is ${rule.shape}.`);
};
