# checkout

Validators for checkout form fields. They never throw on bad user input: every validator returns
`{ ok: true, value }` with the normalized value or `{ ok: false, error: { code, message, fix } }`. Show `error.fix` to
the customer or feed it to a coding agent. No UI, no form library.

```ts
import { validateEmail, validatePhone, validateIban, validateCheckout } from "@franzai/shopkit/checkout";
```

## Exports

- `validateEmail(input)` - trims, lowercases. `validateEmail(" Jane@Example.COM ")` -> `{ ok: true, value: "jane@example.com" }`.
  Code `checkout_email_invalid`.
- `validatePhone(input, { defaultCountry?, callingCodes? })` - to E.164, default country `AT`.
  `validatePhone("0664 1234567")` -> `"+436641234567"`; also `"+43 (0)664 ..."`, `"0043 ..."`. Format only. `CALLING_CODES`
  holds the EU countries, CH, LI, GB, US, CA. Code `checkout_phone_invalid`.
- `validatePostcode(input, { country })` - AT (4 digits), DE (5), CH (4). Strips spaces and a `AT-` prefix.
  Codes `checkout_postcode_invalid`, `checkout_postcode_country_unsupported`.
- `validateIban(input)` - removes spaces, uppercases, checks country, registry length, structure (AT, DE, CH, LI, FR, GB,
  NL, IT, ES, BE) and ISO 7064 mod 97. `validateIban("AT61 1904 3002 3457 3201")` -> `"AT611904300234573201"`.
  `formatIban(compact)` groups by 4; `ibanChecksumOk(compact)`, `IBAN_LENGTHS`. Code `checkout_iban_invalid`.
- `validateBic(input)` - 8 or 11 characters, uppercased. `validateBic("gibaatwwxxx")` -> `"GIBAATWWXXX"`.
- `validateVatId(input, { country? })` - EU VAT id **format only** (no VIES call, does not prove registration).
  `validateVatId("atu 1234.5678")` -> `"ATU12345678"`. Greece is `EL` (`GR` is converted). `VAT_PATTERNS` is the table.
  Codes `checkout_vat_invalid`, `checkout_vat_country_unknown`, `checkout_vat_country_mismatch`.
- `validateAddress(input, { allowedCountries? })` - `name, line1, postcode, city, country` required, `company`, `line2`
  optional. Collects all problems in `error.fields`. The postcode is checked by pattern for AT, DE, CH.
- `validateCheckout(form, rules)` - runs a rule per field over any form shape. Names may be dotted paths
  (`"address.postcode"`). A rule is a validator `(value, form) => Validation` or `{ check, required?: boolean }`
  (`required` defaults to true). Ok: normalized values in the same nested shape. Error: `error.fields` maps each field to
  its `{ code, message, fix }`.
  ```ts
  const result = validateCheckout(form, {
    email: validateEmail,
    phone: { check: (v) => validatePhone(v), required: false },
    "address.postcode": (v, f) => validatePostcode(v, { country: String(getPath(f, "address.country")) }),
  });
  ```
- `getPath(form, "a.b")`, `setPath(obj, "a.b", value)` - the path helpers used by `validateCheckout`.
- `valid(value)`, `invalid(code, message, fix)`, types `Validation<T>`, `FieldError`, `FormError` - to write your own validators.

## Sources

- IBAN lengths and the example IBANs in the tests (AT611904300234573201, DE89370400440532013000, CH9300762011623852957,
  GB82WEST12345698765432, FR1420041010050500013M02606, NL91ABNA0417164300, IT60X0542811101000000123456,
  ES9121000418450200051332, BE68539007547034, LI21088100002324013AA) come from the SWIFT IBAN registry,
  https://www.swift.com/standards/data-standards/iban-international-bank-account-number. The registry file itself was not
  fetched in this build; the lengths and BBAN structures of ten countries were read from the table at
  https://en.wikipedia.org/wiki/International_Bank_Account_Number, and every example above passes the mod 97 test and the
  length and structure check in `test/checkout.test.ts`.
- EU VAT id formats: https://en.wikipedia.org/wiki/VAT_identification_number (formats per member state, read for this
  module) and the official VIES service, https://ec.europa.eu/taxation_customs/vies/ (use it to check that a number is
  actually registered; this module does not). Some per-country details (Belgium leading 0 or 1, Ireland letter ranges,
  Spain letter or digit positions, Northern Ireland `XI`) are from common published format tables, not from the pages above.
- E.164 limit of 15 digits: ITU-T Recommendation E.164, https://www.itu.int/rec/T-REC-E.164.
