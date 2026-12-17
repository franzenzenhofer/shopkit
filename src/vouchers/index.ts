import { randomCode, type CodeOptions } from "../codes/index.ts";
import { fail } from "../errors/index.ts";
import { assertMillis, DAY_MS } from "../time/index.ts";

export type VoucherStatus = "active" | "redeemed" | "void" | "expired";

export interface Voucher {
  readonly code: string;
  /** Value at issue, integer cents. */
  readonly initial: number;
  /** Value still usable, integer cents. */
  readonly balance: number;
  readonly currency: string;
  /** Epoch milliseconds, or null for a voucher that never expires. */
  readonly expiresAt: number | null;
  readonly status: VoucherStatus;
}

export type VoucherEventType = "voucher.issued" | "voucher.redeemed" | "voucher.voided" | "voucher.refunded";

/** One line for your audit log: what happened, to which voucher, when, and the balance before and after. */
export interface VoucherEvent {
  readonly type: VoucherEventType;
  readonly code: string;
  readonly at: number;
  readonly amount: number;
  readonly balanceBefore: number;
  readonly balanceAfter: number;
  readonly note: string;
}

export interface VoucherResult {
  readonly voucher: Voucher;
  readonly event: VoucherEvent;
}

export interface IssueOptions {
  readonly amount: number;
  readonly currency: string;
  readonly now: number;
  /** Use this code instead of generating one (for example to check it is free first). */
  readonly code?: string;
  readonly codeOptions?: CodeOptions;
  readonly expiresAt?: number | null;
  readonly validityDays?: number;
}

export interface VoucherSummary {
  readonly code: string;
  readonly status: VoucherStatus;
  readonly initial: number;
  readonly balance: number;
  readonly used: number;
  readonly currency: string;
  readonly expiresAt: number | null;
  /** Whole days until expiry, 0 once expired, null without expiry. */
  readonly daysLeft: number | null;
  readonly redeemable: boolean;
}

const requireClock = (now: number, label = "now"): number => assertMillis(now, label, "invalid_time");

const requireAmount = (amount: number, field: string): void => {
  if (!Number.isSafeInteger(amount) || amount < 1) {
    fail({ code: "invalid_amount", message: `${field} ${String(amount)} is not a positive whole number of cents.`,
      fix: "Pass integer cents of 1 or more, for example 2500 for 25.00." });
  }
};

interface EventFacts { readonly at: number; readonly amount: number; readonly note: string }

const event = (voucher: Voucher, type: VoucherEventType, facts: EventFacts): VoucherEvent =>
  ({ type, code: voucher.code, ...facts, balanceBefore: voucher.balance, balanceAfter: voucher.balance });

/** The status a voucher really has at `now`: an active voucher past its expiry counts as expired. */
export const effectiveStatus = (voucher: Voucher, now: number): VoucherStatus =>
  voucher.status === "active" && voucher.expiresAt !== null && requireClock(voucher.expiresAt, "expiresAt") <= requireClock(now)
    ? "expired" : voucher.status;

const resolveExpiry = (options: IssueOptions): number | null => {
  if (options.expiresAt === null) return null;
  if (options.expiresAt !== undefined) return requireClock(options.expiresAt, "expiresAt");
  if (options.validityDays === undefined) return null;
  requireAmount(options.validityDays, "validityDays");
  return options.now + options.validityDays * DAY_MS;
};

/** Creates a new active voucher worth `amount`. */
export const issueVoucher = (options: IssueOptions): VoucherResult => {
  requireAmount(options.amount, "Amount");
  requireClock(options.now);
  const voucher: Voucher = { code: options.code ?? randomCode(options.codeOptions), initial: options.amount,
    balance: options.amount, currency: options.currency, expiresAt: resolveExpiry(options), status: "active" };
  const issued = { ...event(voucher, "voucher.issued", { at: options.now, amount: options.amount, note: "" }), balanceBefore: 0 };
  return { voucher, event: issued };
};

const refuse = (voucher: Voucher, code: string, message: string, fix: string): never =>
  fail({ status: 409, code, message: `Voucher ${voucher.code} ${message}`, fix, details: { code: voucher.code } });

const requireUsable = (voucher: Voucher, now: number): void => {
  requireClock(now);
  const status = effectiveStatus(voucher, now);
  if (status === "void") refuse(voucher, "voucher_void", "was voided and cannot be used.", "Issue a new voucher.");
  if (status === "expired") refuse(voucher, "voucher_expired", "has expired.", "Issue a new voucher.");
  if (status === "redeemed") refuse(voucher, "voucher_empty", "has no balance left.", "Issue a new voucher.");
};

/** Takes `amount` cents off the balance (partial redemption). The voucher becomes `redeemed` at exactly 0. */
export const redeem = (voucher: Voucher, amount: number, now: number, reference = ""): VoucherResult => {
  requireAmount(amount, "Amount");
  requireUsable(voucher, now);
  if (amount > voucher.balance) {
    refuse(voucher, "insufficient_balance", `has ${voucher.balance} cents left, ${amount} requested.`,
      `Redeem at most ${voucher.balance} cents and ask for the rest by other means.`);
  }
  const balance = voucher.balance - amount;
  const next: Voucher = { ...voucher, balance, status: balance === 0 ? "redeemed" : "active" };
  return { voucher: next, event: { ...event(voucher, "voucher.redeemed", { at: now, amount, note: reference }), balanceAfter: balance } };
};

/** Cancels a voucher. Its remaining balance is recorded in the event. A fully redeemed voucher cannot be voided. */
export const voidVoucher = (voucher: Voucher, now: number, reason = ""): VoucherResult => {
  requireClock(now);
  if (voucher.status === "void") refuse(voucher, "voucher_void", "is already void.", "Nothing to do.");
  if (voucher.status === "redeemed") {
    refuse(voucher, "voucher_empty", "is fully redeemed and cannot be voided.", "Nothing to cancel.");
  }
  const next: Voucher = { ...voucher, status: "void", balance: 0 };
  return { voucher: next, event: { ...event(voucher, "voucher.voided", { at: now, amount: voucher.balance, note: reason }), balanceAfter: 0 } };
};

/** Puts `amount` cents back on the voucher (a refund as store credit). The balance can never exceed `initial`. */
export const refundToVoucher = (voucher: Voucher, amount: number, now: number, reference = ""): VoucherResult => {
  requireAmount(amount, "Amount");
  if (voucher.status === "void") refuse(voucher, "voucher_void", "was voided and cannot take a refund.", "Issue a new voucher.");
  requireClock(now);
  if (effectiveStatus(voucher, now) === "expired" || (voucher.expiresAt !== null && voucher.expiresAt <= now)) {
    refuse(voucher, "voucher_expired", "has expired and cannot take a refund.", "Issue a new voucher for the refund.");
  }
  if (voucher.balance + amount > voucher.initial) {
    refuse(voucher, "refund_exceeds_initial", `would hold more than its initial ${voucher.initial} cents.`,
      `Refund at most ${voucher.initial - voucher.balance} cents to this voucher.`);
  }
  const balance = voucher.balance + amount;
  const next: Voucher = { ...voucher, balance, status: "active" };
  return { voucher: next, event: { ...event(voucher, "voucher.refunded", { at: now, amount, note: reference }), balanceAfter: balance } };
};

/** Everything a customer-facing "check my voucher" answer needs, with expiry applied at `now`. */
export const voucherSummary = (voucher: Voucher, now: number): VoucherSummary => {
  const status = effectiveStatus(voucher, now);
  const daysLeft = voucher.expiresAt === null ? null : Math.max(0, Math.floor((voucher.expiresAt - now) / DAY_MS));
  return { code: voucher.code, status, initial: voucher.initial, balance: voucher.balance,
    used: voucher.initial - voucher.balance, currency: voucher.currency, expiresAt: voucher.expiresAt, daysLeft,
    redeemable: status === "active" && voucher.balance > 0 };
};
