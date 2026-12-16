import { describe, expect, it } from "vitest";
import { isKitError } from "../src/errors/index.ts";
import {
  createTranslator, formatDate, formatDateTime, formatNumber, formatPercent, negotiateLocale,
} from "../src/i18n/index.ts";

const codeOf = (run: () => unknown): string => {
  try {
    run();
  } catch (error) {
    if (isKitError(error)) return error.code;
    throw error;
  }
  return "no error";
};

const messages = {
  de: {
    greeting: "Hallo {name}!",
    cart: { items: { one: "{count} Artikel im Warenkorb", other: "{count} Artikel im Warenkorb" }, empty: "Dein Warenkorb ist leer" },
    onlyDe: "Nur deutsch",
    mixed: "{count} Tage",
  },
  en: {
    greeting: "Hello {name}!",
    cart: { items: { zero: "No items in your cart", one: "{count} item in your cart", other: "{count} items in your cart" } },
    onlyEn: "Only English",
  },
};

describe("createTranslator", () => {
  const t = createTranslator({ messages, locale: "en", fallback: "de" });

  it("interpolates variables and reads dotted keys", () => {
    expect(t("greeting", { name: "Jane" })).toBe("Hello Jane!");
    expect(createTranslator({ messages, locale: "de", fallback: "en" })("cart.empty")).toBe("Dein Warenkorb ist leer");
  });

  it("picks plural forms with Intl.PluralRules and an explicit zero form", () => {
    expect(t("cart.items", { count: 0 })).toBe("No items in your cart");
    expect(t("cart.items", { count: 1 })).toBe("1 item in your cart");
    expect(t("cart.items", { count: 5 })).toBe("5 items in your cart");
    const de = createTranslator({ messages, locale: "de-AT", fallback: "en" });
    expect(de("cart.items", { count: 1 })).toBe("1 Artikel im Warenkorb");
    expect(de("cart.items", { count: 0 })).toBe("0 Artikel im Warenkorb");
  });

  it("uses the fallback catalog only for keys the locale lacks", () => {
    expect(t("onlyDe")).toBe("Nur deutsch");
    expect(t("onlyEn")).toBe("Only English");
  });

  it("fails loud on missing keys, variables, counts and fallback catalogs", () => {
    expect(codeOf(() => t("nope"))).toBe("i18n_missing_key");
    expect(codeOf(() => t("greeting"))).toBe("i18n_missing_variable");
    expect(codeOf(() => t("cart.items"))).toBe("i18n_missing_count");
    expect(codeOf(() => t("cart"))).toBe("i18n_missing_key");
    expect(codeOf(() => createTranslator({ messages, locale: "en", fallback: "fr" }))).toBe("i18n_no_fallback");
  });
});

describe("formatting (de-AT default)", () => {
  const moment = new Date("2026-12-16T13:30:00Z");

  it("formats dates and date-times in Vienna time", () => {
    expect(formatDate(moment)).toBe("16.12.2026");
    expect(formatDate(moment, { dateStyle: "long" })).toBe("16. Dezember 2026");
    expect(formatDateTime(moment)).toBe("16.12.2026, 14:30");
    expect(formatDateTime(moment, { timeZone: "UTC" })).toBe("16.12.2026, 13:30");
    expect(formatDate("2026-07-01T22:30:00Z")).toBe("02.07.2026");
  });

  it("formats in other locales", () => {
    expect(formatDate(moment, { locale: "en-GB", dateStyle: "long" })).toBe("16 December 2026");
    expect(formatDate(moment, { locale: "en-US", dateStyle: "short" })).toBe("12/16/26");
  });

  it("formats numbers and percents", () => {
    const plain = (text: string): string => text.replace(/\s/g, " ");
    expect(plain(formatNumber(1234567.891))).toBe("1 234 567,891");
    expect(plain(formatNumber(1234.5, { minimumFractionDigits: 2 }))).toBe("1 234,50");
    expect(formatNumber(1234.5, { locale: "de-DE", minimumFractionDigits: 2 })).toBe("1.234,50");
    expect(formatNumber(1234.5, { locale: "en-US" })).toBe("1,234.5");
    expect(formatPercent(0.2).replace(/\s/g, " ")).toBe("20 %");
    expect(formatPercent(0.256, { maximumFractionDigits: 1 }).replace(/\s/g, " ")).toBe("25,6 %");
  });

  it("throws on invalid input", () => {
    expect(codeOf(() => formatDate("not a date"))).toBe("i18n_bad_date");
    expect(codeOf(() => formatNumber(Number.NaN))).toBe("i18n_bad_number");
    expect(codeOf(() => formatDate(moment, { timeZone: "Nowhere/City" }))).toBe("i18n_bad_locale");
    expect(codeOf(() => formatNumber(1, { locale: "not a locale!" }))).toBe("i18n_bad_locale");
  });
});

describe("negotiateLocale", () => {
  const supported = ["de", "en"];

  it("honours q weights and order", () => {
    expect(negotiateLocale("en-US,en;q=0.9,de;q=0.8", supported)).toBe("en");
    expect(negotiateLocale("de-AT,de;q=0.9,en;q=0.5", supported)).toBe("de");
    expect(negotiateLocale("fr;q=0.9, en;q=0.8, de;q=0.7", supported)).toBe("en");
    expect(negotiateLocale("de;q=0.5, en;q=0.9", supported)).toBe("en");
  });

  it("matches regions in both directions and ignores q=0", () => {
    expect(negotiateLocale("de", ["en", "de-AT"])).toBe("de-AT");
    expect(negotiateLocale("de-CH", ["en", "de-AT"])).toBe("de-AT");
    expect(negotiateLocale("en-GB, de;q=0", ["de", "en-US"])).toBe("en-US");
    expect(negotiateLocale("DE-at", ["de-AT", "en"])).toBe("de-AT");
  });

  it("falls back explicitly or to the first supported locale", () => {
    expect(negotiateLocale("fr, ja", supported)).toBe("de");
    expect(negotiateLocale(undefined, supported, "en")).toBe("en");
    expect(negotiateLocale("", supported)).toBe("de");
    expect(negotiateLocale("*", ["en", "de"])).toBe("en");
    expect(codeOf(() => negotiateLocale("de", []))).toBe("i18n_no_supported");
  });
});
