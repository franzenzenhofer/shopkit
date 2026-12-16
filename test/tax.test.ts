import { describe, expect, it } from "vitest";
import { isKitError } from "../src/errors/index.ts";
import {
  creditNoteSplit, formatRate, MULTI_PURPOSE_NOTE, SINGLE_PURPOSE_NOTE, splitGross, splitGrossLines, vatSummary,
  voucherVatRule, type VoucherType,
} from "../src/tax/index.ts";

const codeOf = (run: () => unknown): string => {
  try {
    run();
  } catch (error) {
    if (isKitError(error)) return error.code;
    throw error;
  }
  return "no error";
};

describe("splitGross", () => {
  it("splits 20 % exactly", () => {
    expect(splitGross(12_000, 2000)).toEqual({ gross: 12_000, net: 10_000, vat: 2000 });
  });

  it("net + vat always equals gross", () => {
    for (const rate of [0, 500, 1000, 1300, 2000, 2500]) {
      for (let gross = 0; gross <= 3000; gross += 7) {
        const split = splitGross(gross, rate);
        expect(split.net + split.vat).toBe(gross);
      }
    }
  });

  it("rounds net to the nearest cent", () => {
    expect(splitGross(999, 2000)).toEqual({ gross: 999, net: 833, vat: 166 });
    expect(splitGross(100, 0)).toEqual({ gross: 100, net: 100, vat: 0 });
  });

  it("is symmetric for refunds", () => {
    const plus = splitGross(999, 2000);
    const minus = splitGross(-999, 2000);
    expect(minus.net).toBe(-plus.net);
    expect(minus.vat).toBe(-plus.vat);
  });

  it("rejects bad rates and non-cents", () => {
    expect(codeOf(() => splitGross(100, 20))).toBe("no error");
    expect(codeOf(() => splitGross(100, 0.5))).toBe("tax_bad_rate");
    expect(codeOf(() => splitGross(100, -1))).toBe("tax_bad_rate");
    expect(codeOf(() => splitGross(10.5, 2000))).toBe("money_not_cents");
  });

  it("formats a rate", () => {
    expect(formatRate(2000)).toBe("20 %");
    expect(formatRate(1050)).toBe("10.5 %");
  });
});

describe("splitGrossLines and vatSummary", () => {
  const lines = [
    { sku: "a", gross: 1199, rateBp: 2000 },
    { sku: "b", gross: 1199, rateBp: 2000 },
    { sku: "c", gross: 550, rateBp: 1000 },
    { sku: "d", gross: 300, rateBp: 0 },
  ];

  it("keeps the line fields and adds the split", () => {
    const taxed = splitGrossLines(lines);
    expect(taxed[0]).toMatchObject({ sku: "a", gross: 1199, net: 999, vat: 200, rateBp: 2000 });
  });

  it("summarises per rate in ascending order with totals", () => {
    const summary = vatSummary(lines);
    expect(summary.rates.map((rate) => rate.rateBp)).toEqual([0, 1000, 2000]);
    expect(summary.rates[2]).toEqual({ rateBp: 2000, gross: 2398, net: 1998, vat: 400 });
    expect(summary.totals.gross).toBe(1199 + 1199 + 550 + 300);
    expect(summary.totals.net + summary.totals.vat).toBe(summary.totals.gross);
    expect(summary.rates.reduce((sum, rate) => sum + rate.vat, 0)).toBe(summary.totals.vat);
  });

  it("an empty list gives zero totals", () => {
    expect(vatSummary([])).toEqual({ rates: [], totals: { gross: 0, net: 0, vat: 0 } });
  });
});

describe("voucherVatRule", () => {
  it("multi-purpose: VAT at redemption", () => {
    expect(voucherVatRule("multi_purpose", 2000)).toEqual({ type: "multi_purpose", vatDueAtSale: false,
      saleRateBp: 0, redemptionRateBp: 2000, note: MULTI_PURPOSE_NOTE });
  });

  it("single-purpose: VAT at sale", () => {
    expect(voucherVatRule("single_purpose", 1000)).toEqual({ type: "single_purpose", vatDueAtSale: true,
      saleRateBp: 1000, redemptionRateBp: 0, note: SINGLE_PURPOSE_NOTE });
  });

  it("rejects an unknown type", () => {
    expect(codeOf(() => voucherVatRule("other" as VoucherType, 2000))).toBe("tax_bad_voucher_type");
  });
});

describe("creditNoteSplit", () => {
  const lines = [
    { id: "a", remainingGross: 1000, rateBp: 2000 },
    { id: "b", remainingGross: 500, rateBp: 1000 },
    { id: "c", remainingGross: 0, rateBp: 2000 },
  ];

  it("splits proportionally and adds up", () => {
    const shares = creditNoteSplit(lines, 600);
    expect(shares.map((share) => share.gross)).toEqual([400, 200, 0]);
    expect(shares[0]).toMatchObject({ id: "a", net: 333, vat: 67 });
    expect(shares.reduce((sum, share) => sum + share.gross, 0)).toBe(600);
  });

  it("never exceeds a line, for every amount", () => {
    const odd = [
      { id: "x", remainingGross: 333, rateBp: 2000 },
      { id: "y", remainingGross: 334, rateBp: 2000 },
      { id: "z", remainingGross: 1, rateBp: 1000 },
    ];
    for (let amount = 1; amount <= 668; amount += 1) {
      const shares = creditNoteSplit(odd, amount);
      expect(shares.reduce((sum, share) => sum + share.gross, 0)).toBe(amount);
      shares.forEach((share, index) => expect(share.gross).toBeLessThanOrEqual(odd[index]?.remainingGross ?? 0));
    }
  });

  it("can refund everything", () => {
    expect(creditNoteSplit(lines, 1500).map((share) => share.gross)).toEqual([1000, 500, 0]);
  });

  it("rejects 0 and more than the remaining total", () => {
    expect(codeOf(() => creditNoteSplit(lines, 0))).toBe("tax_credit_amount");
    expect(codeOf(() => creditNoteSplit(lines, 1501))).toBe("tax_credit_amount");
    expect(codeOf(() => creditNoteSplit(lines, 10.5))).toBe("tax_credit_amount");
  });
});
