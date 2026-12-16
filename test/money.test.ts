import { describe, expect, it } from "vitest";
import { isKitError } from "../src/errors/index.ts";
import {
  addAll, allocate, assertCents, formatMoney, fromCents, isCents, parseMoney, percentOf, percentOfBp, scaleRound,
  toCents,
} from "../src/money/index.ts";

describe("toCents and parseMoney edges", () => {
  it("toCents rounds half away from zero, never returns -0, refuses unsafe results", () => {
    expect(toCents(-0.125)).toBe(-13);
    expect(toCents(0.125)).toBe(13);
    expect(Object.is(toCents(-0.001), -0)).toBe(false);
    expect(codeOf(() => toCents(1e20))).toBe("money_not_cents");
  });
  it("parseMoney of -0 is 0, not -0", () => {
    expect(Object.is(parseMoney("-0", { allowNegative: true }), -0)).toBe(false);
  });
});

describe("negative zero", () => {
  it("allocate never returns -0 for a negative total", () => {
    const parts = allocate(-5, [1, 0]);
    expect(parts.map((part) => Object.is(part, -0))).toEqual([false, false]);
    expect(parts).toEqual([-5, 0]);
  });
});

const codeOf = (run: () => unknown): string => {
  try {
    run();
  } catch (error) {
    if (isKitError(error)) return error.code;
    throw error;
  }
  return "no error";
};

describe("cents helpers", () => {
  it("isCents accepts safe integers in range only", () => {
    expect(isCents(0)).toBe(true);
    expect(isCents(1250)).toBe(true);
    expect(isCents(-5)).toBe(false);
    expect(isCents(-5, { min: -10 })).toBe(true);
    expect(isCents(12.5)).toBe(false);
    expect(isCents("12")).toBe(false);
    expect(isCents(Number.NaN)).toBe(false);
    expect(isCents(101, { max: 100 })).toBe(false);
  });

  it("assertCents returns the value or throws money_not_cents", () => {
    expect(assertCents(5, "price")).toBe(5);
    expect(codeOf(() => assertCents(1.5, "price"))).toBe("money_not_cents");
  });

  it("toCents and fromCents convert", () => {
    expect(toCents(12.5)).toBe(1250);
    expect(toCents(19.99)).toBe(1999);
    expect(fromCents(1250)).toBe(12.5);
    expect(codeOf(() => toCents(Number.NaN))).toBe("money_not_cents");
  });
});

describe("rounding and percent", () => {
  it("scaleRound rounds half away from zero", () => {
    expect(scaleRound(5, 1, 2)).toBe(3);
    expect(scaleRound(-5, 1, 2)).toBe(-3);
    expect(scaleRound(4, 1, 3)).toBe(1);
    expect(scaleRound(Number.MAX_SAFE_INTEGER, 10_000, 10_000)).toBe(Number.MAX_SAFE_INTEGER);
    expect(codeOf(() => scaleRound(1, 1, 0))).toBe("money_bad_scale");
  });

  it("percentOf and percentOfBp", () => {
    expect(percentOf(1050, 20)).toBe(210);
    expect(percentOf(999, 7.25)).toBe(72);
    expect(percentOfBp(1000, 2000)).toBe(200);
    expect(percentOf(-1050, 10)).toBe(-105);
    expect(codeOf(() => percentOf(100, 1.234))).toBe("money_bad_percent");
  });

  it("addAll sums and rejects floats", () => {
    expect(addAll([100, 250, -50])).toBe(300);
    expect(addAll([])).toBe(0);
    expect(codeOf(() => addAll([1, 0.5]))).toBe("money_not_cents");
  });
});

describe("allocate", () => {
  it("splits 100 in three equal parts exactly", () => {
    expect(allocate(100, [1, 1, 1])).toEqual([34, 33, 33]);
  });

  it("always adds up to the total", () => {
    for (const total of [0, 1, 7, 99, 1000, 123_457]) {
      const parts = allocate(total, [3, 5, 7, 11]);
      expect(parts.reduce((a, b) => a + b, 0)).toBe(total);
    }
  });

  it("follows the weights and gives zero weights nothing", () => {
    expect(allocate(1000, [1, 3])).toEqual([250, 750]);
    expect(allocate(10, [0, 1, 0])).toEqual([0, 10, 0]);
  });

  it("handles negative totals symmetrically", () => {
    expect(allocate(-100, [1, 1, 1])).toEqual([-34, -33, -33]);
  });

  it("rejects empty, zero-sum and fractional weights", () => {
    expect(codeOf(() => allocate(10, []))).toBe("money_bad_weights");
    expect(codeOf(() => allocate(10, [0, 0]))).toBe("money_bad_weights");
    expect(codeOf(() => allocate(10, [0.5, 1]))).toBe("money_not_cents");
  });
});

describe("formatMoney", () => {
  it("formats with the default locale and currency label", () => {
    const text = formatMoney(123_456).replace(/\s/g, " ");
    expect(text.endsWith(",56 EUR")).toBe(true);
    expect(text.startsWith("1")).toBe(true);
    expect(formatMoney(5)).toBe("0,05 EUR");
  });

  it("takes locale and any currency label", () => {
    expect(formatMoney(250_000, { locale: "en-US", currency: "FES" })).toBe("2,500.00 FES");
    expect(formatMoney(1250, { locale: "de-DE", currency: "" })).toBe("12,50");
    expect(formatMoney(-1250, { locale: "en-US", currency: "USD" })).toBe("-12.50 USD");
  });

  it("rejects non-integers", () => {
    expect(codeOf(() => formatMoney(1.5))).toBe("money_not_cents");
  });
});

describe("parseMoney", () => {
  it("parses the common shapes", () => {
    expect(parseMoney("12,50")).toBe(1250);
    expect(parseMoney("12.50")).toBe(1250);
    expect(parseMoney("1.234,56")).toBe(123_456);
    expect(parseMoney("1,234.56")).toBe(123_456);
    expect(parseMoney("12")).toBe(1200);
    expect(parseMoney("12,5")).toBe(1250);
    expect(parseMoney("1.234.567")).toBe(123_456_700);
    expect(parseMoney("  25 ")).toBe(2500);
  });

  it("strips a given currency label and allows negatives on request", () => {
    expect(parseMoney("12,50 FES", { currency: "fes" })).toBe(1250);
    expect(parseMoney("-3,00", { allowNegative: true })).toBe(-300);
    expect(codeOf(() => parseMoney("-3,00"))).toBe("money_parse");
  });

  it("rejects bad input with money_parse", () => {
    for (const bad of ["", "abc", "12,505", "1.234", "12,", ",50", "1,2,3,4x", "1.2.3,4.5", "12 EUR", "1..2", "12,50,10"]) {
      expect(codeOf(() => parseMoney(bad)), bad).toBe("money_parse");
    }
  });

  it("round-trips formatMoney in en-US", () => {
    for (const cents of [0, 5, 99, 100, 123_456, 99_999_999]) {
      expect(parseMoney(formatMoney(cents, { locale: "en-US", currency: "" }))).toBe(cents);
    }
  });
});
