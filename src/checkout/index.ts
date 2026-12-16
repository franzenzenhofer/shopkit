/**
 * Checkout validators: email, phone (E.164), postcode, IBAN, BIC, EU VAT id format, address and whole forms.
 * Every validator returns `{ ok: true, value }` (normalized) or `{ ok: false, error: { code, message, fix } }`.
 */
export { validateAddress, type Address, type AddressInput, type AddressOptions } from "./address.ts";
export { formatIban, IBAN_LENGTHS, ibanChecksumOk, validateBic, validateIban } from "./bank.ts";
export {
  CALLING_CODES, validateEmail, validatePhone, validatePostcode, type PhoneOptions, type PostcodeOptions,
} from "./contact.ts";
export {
  getPath, setPath, validateCheckout, type FieldRule, type FieldValidator, type FormRules,
} from "./form.ts";
export { invalid, valid, type FieldError, type FormError, type Validation } from "./result.ts";
export { validateVatId, VAT_PATTERNS, type VatOptions } from "./vat.ts";
