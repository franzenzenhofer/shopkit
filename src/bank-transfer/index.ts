import { validateBic, validateIban } from "../checkout/index.ts";
import { fail } from "../errors/index.ts";

const DAY_MS = 86_400_000;
const REFERENCE_PREFIX = "ORDER";

export interface BankInstructionsInput {
  readonly iban: string;
  readonly bic: string;
  /** Account holder / payee name. */
  readonly holder: string;
  /** Integer cents. */
  readonly amount: number;
  readonly reference: string;
  readonly dueDays: number;
  /** Current time in milliseconds (default `Date.now()`). */
  readonly now?: number;
}

/** Everything a customer needs to pay one order by transfer. `dueAt` is a millisecond timestamp. */
export interface BankInstructions {
  readonly iban: string;
  readonly bic: string;
  readonly holder: string;
  readonly amount: number;
  readonly reference: string;
  readonly dueAt: number;
}

export interface TransferMatch {
  readonly matches: boolean;
  /** received minus expected, integer cents (negative = too little). */
  readonly difference: number;
}

/** A payment reference that survives bank forms: upper case letters, digits and dashes only. */
export const transferReference = (orderNumber: string | number): string => {
  const cleaned = String(orderNumber).toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  if (cleaned === "") {
    fail({ code: "transfer_reference_empty", message: "The order number has no letters or digits.", fix: "Pass a non-empty order number." });
  }
  return cleaned.startsWith(REFERENCE_PREFIX) ? cleaned : `${REFERENCE_PREFIX}-${cleaned}`;
};

const assertCents = (value: number, name: string): void => {
  if (!Number.isSafeInteger(value) || value < 0) {
    fail({ code: "transfer_bad_amount", message: `${name} must be a non-negative integer (cents), got ${value}.`, fix: "Pass integer cents." });
  }
};

const assertClock = (value: number): number => {
  if (!Number.isFinite(value)) {
    fail({ code: "transfer_bad_time", message: `${String(value)} is not a finite timestamp.`,
      fix: "Pass milliseconds since the epoch, for example Date.now()." });
  }
  return value;
};

/** Payment instructions for one order, with the due moment `dueDays` after `now`. */
export const bankInstructions = (input: BankInstructionsInput): BankInstructions => {
  assertCents(input.amount, "amount");
  if (!Number.isFinite(input.dueDays) || input.dueDays < 0) {
    fail({ code: "transfer_bad_due_days", message: `dueDays must be 0 or more, got ${input.dueDays}.`, fix: "Pass a number of days such as 14." });
  }
  const iban = validateIban(input.iban);
  if (!iban.ok) fail({ code: "transfer_bad_iban", message: iban.error.message, fix: iban.error.fix });
  const bic = validateBic(input.bic);
  if (!bic.ok) fail({ code: "transfer_bad_bic", message: bic.error.message, fix: bic.error.fix });
  return {
    iban: input.iban, bic: input.bic, holder: input.holder, amount: input.amount, reference: input.reference,
    dueAt: assertClock(input.now ?? Date.now()) + input.dueDays * DAY_MS,
  };
};

/** Exact amount comparison (integer cents, no tolerance): partial and over payments are both a mismatch. */
export const matchTransfer = (expected: number, received: number): TransferMatch => {
  assertCents(expected, "expected");
  assertCents(received, "received");
  return { matches: expected === received, difference: received - expected };
};

/** True once the due moment has passed (the due moment itself is still in time). `now` defaults to Date.now(). */
export const isOverdue = (dueAt: number, now: number = Date.now()): boolean => {
  assertClock(dueAt);
  return assertClock(now) > dueAt;
};
