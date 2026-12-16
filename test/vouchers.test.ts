import { describe, expect, it } from "vitest";
import { isKitError } from "../src/errors/index.ts";
import {
  effectiveStatus, issueVoucher, redeem, refundToVoucher, voidVoucher, voucherSummary, type Voucher,
} from "../src/vouchers/index.ts";

const NOW = Date.UTC(2026, 11, 16);
const DAY = 86_400_000;

const codeOf = (fn: () => unknown): string => {
  try { fn(); } catch (error) { return isKitError(error) ? error.code : "other"; }
  return "none";
};

const fresh = (extra: { validityDays?: number } = { validityDays: 30 }): Voucher =>
  issueVoucher({ amount: 5000, currency: "EUR", now: NOW, code: "GIFT-AAAA", ...extra }).voucher;

describe("expiry and size edges", () => {
  it("a fully redeemed voucher past its expiry takes no refund", () => {
    const voucher = fresh({ validityDays: 1 });
    const empty = redeem(voucher, 5000, NOW).voucher;
    expect(codeOf(() => refundToVoucher(empty, 100, NOW + 2 * DAY))).toBe("voucher_expired");
  });
  it("refuses amounts beyond the safe integer range", () => {
    expect(codeOf(() => issueVoucher({ amount: 1e21, currency: "EUR", now: NOW }))).toBe("invalid_amount");
    expect(codeOf(() => issueVoucher({ amount: 100, currency: "EUR", now: NOW, validityDays: 1e300 }))).toBe("invalid_amount");
  });
});

describe("invalid clock", () => {
  it("a NaN now cannot bypass expiry", () => {
    const voucher = fresh({ validityDays: 1 });
    expect(codeOf(() => redeem(voucher, 100, Number.NaN))).toBe("invalid_time");
  });
});

describe("issueVoucher", () => {
  it("issues an active voucher with an event", () => {
    const { voucher, event } = issueVoucher({ amount: 2500, currency: "EUR", now: NOW, validityDays: 365,
      codeOptions: { prefix: "GIFT" } });
    expect(voucher).toMatchObject({ initial: 2500, balance: 2500, currency: "EUR", status: "active",
      expiresAt: NOW + 365 * DAY });
    expect(voucher.code).toMatch(/^GIFT-[2-9A-Z]{4}-[2-9A-Z]{4}-[2-9A-Z]{4}$/);
    expect(event).toMatchObject({ type: "voucher.issued", code: voucher.code, at: NOW, amount: 2500,
      balanceBefore: 0, balanceAfter: 2500 });
  });
  it("can be open ended and rejects bad amounts", () => {
    expect(fresh({}).expiresAt).toBeNull();
    expect(codeOf(() => issueVoucher({ amount: 0, currency: "EUR", now: NOW }))).toBe("invalid_amount");
    expect(codeOf(() => issueVoucher({ amount: 10.5, currency: "EUR", now: NOW }))).toBe("invalid_amount");
  });
});

describe("redeem", () => {
  it("redeems partly and then fully, without touching the input", () => {
    const start = fresh();
    const first = redeem(start, 1200, NOW + DAY, "order 1");
    expect(first.voucher).toMatchObject({ balance: 3800, status: "active" });
    expect(first.event).toMatchObject({ type: "voucher.redeemed", amount: 1200, balanceBefore: 5000,
      balanceAfter: 3800, note: "order 1" });
    expect(start.balance).toBe(5000);
    const second = redeem(first.voucher, 3800, NOW + 2 * DAY);
    expect(second.voucher).toMatchObject({ balance: 0, status: "redeemed" });
    expect(codeOf(() => redeem(second.voucher, 1, NOW))).toBe("voucher_empty");
  });
  it("refuses too much, bad amounts, void and expired", () => {
    expect(codeOf(() => redeem(fresh(), 5001, NOW))).toBe("insufficient_balance");
    expect(codeOf(() => redeem(fresh(), 0, NOW))).toBe("invalid_amount");
    expect(codeOf(() => redeem(voidVoucher(fresh(), NOW).voucher, 1, NOW))).toBe("voucher_void");
    expect(codeOf(() => redeem(fresh(), 1, NOW + 30 * DAY))).toBe("voucher_expired");
    expect(redeem(fresh(), 1, NOW + 30 * DAY - 1).voucher.balance).toBe(4999);
  });
});

describe("voidVoucher", () => {
  it("voids with the lost balance in the event", () => {
    const { voucher, event } = voidVoucher(fresh(), NOW, "fraud");
    expect(voucher).toMatchObject({ status: "void", balance: 0 });
    expect(event).toMatchObject({ type: "voucher.voided", amount: 5000, balanceBefore: 5000, balanceAfter: 0, note: "fraud" });
  });
  it("refuses a second void and a used-up voucher", () => {
    expect(codeOf(() => voidVoucher(voidVoucher(fresh(), NOW).voucher, NOW))).toBe("voucher_void");
    const empty = redeem(fresh(), 5000, NOW).voucher;
    expect(codeOf(() => voidVoucher(empty, NOW))).toBe("voucher_empty");
  });
});

describe("refundToVoucher", () => {
  it("restores balance and reactivates a used-up voucher", () => {
    const empty = redeem(fresh(), 5000, NOW).voucher;
    const { voucher, event } = refundToVoucher(empty, 2000, NOW + DAY, "refund r1");
    expect(voucher).toMatchObject({ balance: 2000, status: "active" });
    expect(event).toMatchObject({ type: "voucher.refunded", amount: 2000, balanceBefore: 0, balanceAfter: 2000 });
  });
  it("never exceeds the initial value and refuses void or expired", () => {
    expect(codeOf(() => refundToVoucher(fresh(), 1, NOW))).toBe("refund_exceeds_initial");
    expect(codeOf(() => refundToVoucher(voidVoucher(fresh(), NOW).voucher, 1, NOW))).toBe("voucher_void");
    const used = redeem(fresh(), 100, NOW).voucher;
    expect(codeOf(() => refundToVoucher(used, 100, NOW + 40 * DAY))).toBe("voucher_expired");
  });
});

describe("voucherSummary", () => {
  it("summarises an active voucher", () => {
    const used = redeem(fresh(), 1000, NOW).voucher;
    expect(voucherSummary(used, NOW + 10 * DAY)).toMatchObject({ status: "active", used: 1000, balance: 4000,
      daysLeft: 20, redeemable: true });
  });
  it("applies expiry at read time", () => {
    const voucher = fresh();
    expect(effectiveStatus(voucher, NOW + 31 * DAY)).toBe("expired");
    expect(voucherSummary(voucher, NOW + 31 * DAY)).toMatchObject({ status: "expired", daysLeft: 0, redeemable: false });
    expect(voucherSummary(fresh({}), NOW)).toMatchObject({ daysLeft: null, redeemable: true });
  });
});
