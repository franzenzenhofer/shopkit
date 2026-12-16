import { describe, expect, it } from "vitest";
import { bankInstructions, isOverdue, matchTransfer, transferReference } from "../src/bank-transfer/index.ts";
import { isKitError } from "../src/errors/index.ts";

const account = { iban: "AT611904300234573201", bic: "BKAUATWW", holder: "Example Shop GmbH" };
const NOW = 1_800_000_000_000;

describe("transferReference", () => {
  it("normalises and prefixes", () => {
    expect(transferReference("1042")).toBe("ORDER-1042");
    expect(transferReference("ab 12/x")).toBe("ORDER-AB-12-X");
    expect(transferReference("order-7")).toBe("ORDER-7");
    expect(transferReference(55)).toBe("ORDER-55");
  });
  it("rejects empty", () => {
    expect(() => transferReference("  ")).toThrow(expect.objectContaining({ code: "transfer_reference_empty" }));
  });
});

describe("bankInstructions", () => {
  it("computes the due moment", () => {
    const result = bankInstructions({ ...account, amount: 4500, reference: "ORDER-1", dueDays: 14, now: NOW });
    expect(result.dueAt).toBe(NOW + 14 * 86_400_000);
    expect(result.amount).toBe(4500);
    expect(result.iban).toBe(account.iban);
  });
  it("fails on non-integer cents", () => {
    try {
      bankInstructions({ ...account, amount: 10.5, reference: "R", dueDays: 1, now: NOW });
      expect.unreachable();
    } catch (error) {
      expect(isKitError(error) && error.code).toBe("transfer_bad_amount");
    }
  });
});

describe("matchTransfer and isOverdue", () => {
  it("matches exactly", () => {
    expect(matchTransfer(4500, 4500)).toEqual({ matches: true, difference: 0 });
  });
  it("reports the difference", () => {
    expect(matchTransfer(4500, 4000)).toEqual({ matches: false, difference: -500 });
    expect(matchTransfer(4500, 4501)).toEqual({ matches: false, difference: 1 });
  });
  it("due moment is still in time", () => {
    expect(isOverdue(NOW, NOW)).toBe(false);
    expect(isOverdue(NOW, NOW + 1)).toBe(true);
  });
});
