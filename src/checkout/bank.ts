/** IBAN (length per country, structure, mod 97) and BIC format validators. */
import { invalid, notText, valid, type Validation } from "./result.ts";

/** IBAN length per country (SWIFT IBAN registry): EU/EEA members, CH, LI, GB, NO, IS, MC, SM. */
export const IBAN_LENGTHS: Readonly<Record<string, number>> = {
  AT: 20, BE: 16, BG: 22, HR: 21, CY: 28, CZ: 24, DK: 18, EE: 20, FI: 18, FR: 27, DE: 22, GR: 27, HU: 28, IE: 22,
  IT: 27, LV: 21, LT: 20, LU: 20, MT: 31, NL: 18, PL: 28, PT: 25, RO: 24, SK: 24, SI: 19, ES: 24, SE: 24,
  CH: 21, LI: 21, GB: 22, NO: 15, IS: 26, MC: 27, SM: 27,
};

/** BBAN structure (the part after country and check digits) for the countries shops see most. Others: alphanumeric. */
const BBAN_STRUCTURE: Readonly<Record<string, RegExp>> = {
  AT: /^\d{16}$/, DE: /^\d{18}$/, CH: /^\d{5}[A-Z0-9]{12}$/, LI: /^\d{5}[A-Z0-9]{12}$/,
  FR: /^\d{10}[A-Z0-9]{11}\d{2}$/, GB: /^[A-Z]{4}\d{14}$/, NL: /^[A-Z]{4}\d{10}$/,
  IT: /^[A-Z]\d{10}[A-Z0-9]{12}$/, ES: /^\d{20}$/, BE: /^\d{12}$/,
};

const GROUP = 4;
const MOD = 97;

/** ISO 7064 mod 97-10 over the rearranged IBAN, letters as 10..35, computed in chunks (no BigInt needed). */
export const ibanChecksumOk = (compact: string): boolean => {
  const rearranged = compact.slice(GROUP) + compact.slice(0, GROUP);
  const digits = [...rearranged].map((char) => (/[A-Z]/.test(char) ? String(char.charCodeAt(0) - 55) : char)).join("");
  let remainder = 0;
  for (const char of digits) remainder = (remainder * 10 + Number(char)) % MOD;
  return remainder === 1;
};

/** "AT611904300234573201" -> "AT61 1904 3002 3457 3201". */
export const formatIban = (compact: string): string => compact.replace(/(.{4})(?=.)/g, "$1 ");

const badIban = (input: string, why: string, fix: string): Validation<never> =>
  invalid("checkout_iban_invalid", `"${input}" is not a valid IBAN: ${why}.`, fix);

/**
 * Validates an IBAN: spaces are removed, letters uppercased, then country, length, structure and mod 97 are checked.
 * The value is the compact form without spaces; use `formatIban` for display.
 */
export const validateIban = (input: unknown): Validation<string> => {
  if (typeof input !== "string") return notText("iban");
  const compact = input.replace(/\s+/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(compact)) {
    return badIban(input, "it must start with two letters and two check digits", "Copy the IBAN from the bank statement, for example AT61 1904 3002 3457 3201.");
  }
  const country = compact.slice(0, 2);
  const expected = IBAN_LENGTHS[country];
  if (expected === undefined) return badIban(input, `country ${country} is not supported`, "Use an IBAN from a SEPA country.");
  if (compact.length !== expected) {
    return badIban(input, `${country} IBANs have ${expected} characters, this has ${compact.length}`, "Check for a missing or extra character.");
  }
  const structure = BBAN_STRUCTURE[country];
  if (structure !== undefined && !structure.test(compact.slice(GROUP))) {
    return badIban(input, `the account part does not match the ${country} structure`, "Check the letters and digits against the bank statement.");
  }
  if (!ibanChecksumOk(compact)) {
    return badIban(input, "the check digits do not match", "A digit was probably mistyped; compare it with the bank statement.");
  }
  return valid(compact);
};

const BIC = /^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}(?:[A-Z0-9]{3})?$/;

/** BIC/SWIFT code: 8 or 11 characters (bank 4 letters, country 2 letters, location 2, branch 3 optional). Uppercased. */
export const validateBic = (input: unknown): Validation<string> => {
  if (typeof input !== "string") return notText("bic");
  const bic = input.replace(/\s+/g, "").toUpperCase();
  if (BIC.test(bic)) return valid(bic);
  return invalid("checkout_bic_invalid", `"${input}" is not a BIC.`,
    "A BIC has 8 or 11 characters: 4 letters bank, 2 letters country, 2 characters location, optional 3 characters branch.");
};
