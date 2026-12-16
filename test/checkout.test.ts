import { describe, expect, it } from "vitest";
import {
  formatIban, getPath, validateAddress, validateBic, validateCheckout, validateEmail, validateIban, validatePhone,
  validatePostcode, validateVatId, type Validation,
} from "../src/checkout/index.ts";

const okValue = (result: Validation<unknown>): unknown => (result.ok ? result.value : `ERROR ${result.error.code}`);
const errCode = (result: Validation<unknown>): string => (result.ok ? "ok" : result.error.code);

describe("validateEmail", () => {
  it("normalizes valid addresses", () => {
    expect(okValue(validateEmail("  Jane.Doe+shop@Example.COM "))).toBe("jane.doe+shop@example.com");
    expect(okValue(validateEmail("a@b.co.at"))).toBe("a@b.co.at");
  });

  it("rejects broken addresses with a fix", () => {
    for (const bad of ["", "no-at.example.com", "a@b", "a b@example.com", "a@@example.com", ".a@example.com", "a..b@example.com", "a@-x.com"]) {
      expect(errCode(validateEmail(bad))).toBe("checkout_email_invalid");
    }
    const result = validateEmail("nope");
    expect(!result.ok && result.error.fix).toContain("name@example.com");
    expect(errCode(validateEmail(42))).toBe("checkout_not_text");
  });
});

describe("validatePhone", () => {
  it("normalizes international and national Austrian numbers to E.164", () => {
    expect(okValue(validatePhone("+43 664 1234567"))).toBe("+436641234567");
    expect(okValue(validatePhone("0043 664 123 45 67"))).toBe("+436641234567");
    expect(okValue(validatePhone("+43 (0)664 1234567"))).toBe("+436641234567");
    expect(okValue(validatePhone("0664/1234567"))).toBe("+436641234567");
    expect(okValue(validatePhone("(01) 5877766"))).toBe("+4315877766");
  });

  it("uses another default country or any explicit one", () => {
    expect(okValue(validatePhone("030 12345678", { defaultCountry: "DE" }))).toBe("+493012345678");
    expect(okValue(validatePhone("+41 44 668 18 00", { defaultCountry: "DE" }))).toBe("+41446681800");
  });

  it("rejects letters, too short and too long numbers, unknown default country", () => {
    expect(errCode(validatePhone("call me"))).toBe("checkout_phone_invalid");
    expect(errCode(validatePhone("+43 12"))).toBe("checkout_phone_invalid");
    expect(errCode(validatePhone("+43 664 123456789012345"))).toBe("checkout_phone_invalid");
    expect(errCode(validatePhone("664 1234567"))).toBe("checkout_phone_invalid");
    expect(errCode(validatePhone("0664 1234567", { defaultCountry: "ZZ" }))).toBe("checkout_phone_invalid");
  });
});

describe("validatePostcode", () => {
  it("accepts AT, DE and CH codes and strips prefixes and spaces", () => {
    expect(okValue(validatePostcode("1010", { country: "AT" }))).toBe("1010");
    expect(okValue(validatePostcode("AT-1010", { country: "at" }))).toBe("1010");
    expect(okValue(validatePostcode(" 10115 ", { country: "DE" }))).toBe("10115");
    expect(okValue(validatePostcode("CH 8001", { country: "CH" }))).toBe("8001");
  });

  it("rejects wrong shapes and unsupported countries", () => {
    expect(errCode(validatePostcode("101", { country: "AT" }))).toBe("checkout_postcode_invalid");
    expect(errCode(validatePostcode("0123", { country: "AT" }))).toBe("checkout_postcode_invalid");
    expect(errCode(validatePostcode("1011", { country: "DE" }))).toBe("checkout_postcode_invalid");
    expect(errCode(validatePostcode("80010", { country: "CH" }))).toBe("checkout_postcode_invalid");
    expect(errCode(validatePostcode("75001", { country: "FR" }))).toBe("checkout_postcode_country_unsupported");
  });
});

describe("validateIban", () => {
  const examples = [
    "AT611904300234573201", "DE89370400440532013000", "CH9300762011623852957", "GB82WEST12345698765432",
    "FR1420041010050500013M02606", "NL91ABNA0417164300", "IT60X0542811101000000123456", "ES9121000418450200051332",
    "BE68539007547034", "LI21088100002324013AA",
  ];

  it("accepts the registry example IBANs of ten countries, with or without spaces", () => {
    for (const iban of examples) expect(okValue(validateIban(iban))).toBe(iban);
    expect(okValue(validateIban("at61 1904 3002 3457 3201"))).toBe("AT611904300234573201");
    expect(formatIban("AT611904300234573201")).toBe("AT61 1904 3002 3457 3201");
  });

  it("rejects a mistyped digit, wrong length, unknown country and bad structure", () => {
    expect(errCode(validateIban("AT621904300234573201"))).toBe("checkout_iban_invalid");
    expect(errCode(validateIban("DE8937040044053201300"))).toBe("checkout_iban_invalid");
    expect(errCode(validateIban("XX89370400440532013000"))).toBe("checkout_iban_invalid");
    expect(errCode(validateIban("DE8937040044053201300A"))).toBe("checkout_iban_invalid");
    expect(errCode(validateIban("12345"))).toBe("checkout_iban_invalid");
    const result = validateIban("DE89370400440532013001");
    expect(!result.ok && result.error.message).toContain("check digits");
  });
});

describe("validateBic", () => {
  it("accepts 8 and 11 character codes and uppercases", () => {
    expect(okValue(validateBic("gibaatwwxxx"))).toBe("GIBAATWWXXX");
    expect(okValue(validateBic("COBADEFF"))).toBe("COBADEFF");
    expect(okValue(validateBic("UBSWCHZH80A"))).toBe("UBSWCHZH80A");
  });

  it("rejects wrong lengths and digits in the bank part", () => {
    for (const bad of ["COBADEF", "COBADEFFX", "1OBADEFF", "COBA-DEFF"]) expect(errCode(validateBic(bad))).toBe("checkout_bic_invalid");
  });
});

describe("validateVatId", () => {
  const formats: readonly string[] = [
    "ATU12345678", "BE0123456789", "BG123456789", "BG1234567890", "CY12345678X", "CZ12345678", "DE123456789", "DK12345678",
    "EE123456789", "EL123456789", "ESX1234567X", "ES12345678Z", "FI12345678", "FRAB123456789", "FR12345678901", "HR12345678901",
    "HU12345678", "IE1234567FA", "IE1X23456A", "IT12345678901", "LT123456789", "LT123456789012", "LU12345678", "LV12345678901",
    "MT12345678", "NL123456789B01", "PL1234567890", "PT123456789", "RO12", "RO1234567890", "SE123456789012", "SI12345678",
    "SK1234567890", "XI123456789", "XIGD123",
  ];

  it("accepts the format of every EU member state", () => {
    for (const id of formats) expect(okValue(validateVatId(id))).toBe(id);
  });

  it("normalizes separators, case and the Greek GR prefix", () => {
    expect(okValue(validateVatId("atu 1234.5678"))).toBe("ATU12345678");
    expect(okValue(validateVatId("DE 123-456-789", { country: "DE" }))).toBe("DE123456789");
    expect(okValue(validateVatId("GR123456789", { country: "GR" }))).toBe("EL123456789");
  });

  it("rejects wrong shapes, unknown prefixes and a country mismatch", () => {
    expect(errCode(validateVatId("ATU1234567"))).toBe("checkout_vat_invalid");
    expect(errCode(validateVatId("AT12345678"))).toBe("checkout_vat_invalid");
    expect(errCode(validateVatId("NL123456789B1"))).toBe("checkout_vat_invalid");
    expect(errCode(validateVatId("US123456789"))).toBe("checkout_vat_country_unknown");
    expect(errCode(validateVatId("DE123456789", { country: "AT" }))).toBe("checkout_vat_country_mismatch");
  });
});

describe("validateAddress", () => {
  it("normalizes a good Austrian address", () => {
    const result = validateAddress({ name: "  Jane   Doe ", line1: "Example Street 1", line2: " ", postcode: "AT-1010", city: "Wien", country: "at" });
    expect(result).toEqual({ ok: true, value: { name: "Jane Doe", line1: "Example Street 1", postcode: "1010", city: "Wien", country: "AT" } });
  });

  it("collects every field error", () => {
    const result = validateAddress({ name: "", line1: "x", postcode: "12", city: "", country: "DE" });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(Object.keys(result.error.fields ?? {}).sort()).toEqual(["city", "name", "postcode"]);
    expect(result.error.fields?.postcode?.code).toBe("checkout_postcode_invalid");
  });

  it("accepts any postcode text in countries without a rule and enforces allowed countries", () => {
    expect(okValue(validateAddress({ name: "A", line1: "B", postcode: "75001", city: "Paris", country: "FR" })))
      .toMatchObject({ postcode: "75001", country: "FR" });
    const blocked = validateAddress({ name: "A", line1: "B", postcode: "1010", city: "C", country: "AT" }, { allowedCountries: ["DE"] });
    expect(!blocked.ok && blocked.error.fields?.country?.code).toBe("checkout_country_not_served");
  });
});

describe("validateCheckout", () => {
  const rules = {
    email: validateEmail,
    phone: { check: (value: unknown) => validatePhone(value), required: false },
    "address.country": (value: unknown) => (typeof value === "string" ? { ok: true as const, value: value.toUpperCase() } : validateEmail(value)),
    "address.postcode": (value: unknown, form: Record<string, unknown>) =>
      validatePostcode(value, { country: String(getPath(form, "address.country")) }),
    iban: validateIban,
  };

  it("returns normalized nested values and leaves out unruled and empty optional fields", () => {
    const result = validateCheckout({ email: "A@Example.com", phone: "", address: { country: "de", postcode: "10115", note: "x" },
      iban: "DE89 3704 0044 0532 0130 00", coupon: "X" }, rules);
    expect(result).toEqual({ ok: true, value: { email: "a@example.com", address: { country: "DE", postcode: "10115" },
      iban: "DE89370400440532013000" } });
  });

  it("aggregates all field errors, uses form context and handles non-object forms", () => {
    const result = validateCheckout({ email: "nope", phone: "abc", address: { country: "AT", postcode: "10115" } }, rules);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("checkout_invalid");
    expect(Object.fromEntries(Object.entries(result.error.fields ?? {}).map(([name, error]) => [name, error.code]))).toEqual({
      email: "checkout_email_invalid", phone: "checkout_phone_invalid", "address.postcode": "checkout_postcode_invalid",
      iban: "checkout_required",
    });
    expect(errCode(validateCheckout("not a form", { email: validateEmail }))).toBe("checkout_invalid");
  });
});
