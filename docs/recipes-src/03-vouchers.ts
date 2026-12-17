import { fail } from "../../src/errors/index.ts";
import { update } from "../../src/store/index.ts";
import type { DocStore } from "../../src/store/index.ts";
import { issueVoucher, redeem } from "../../src/vouchers/index.ts";
import type { Voucher } from "../../src/vouchers/index.ts";

/** The voucher plus the ids of the till requests that were already taken off it. */
export interface StoredVoucher extends Voucher {
  readonly requests: readonly string[];
}

/** Sell a voucher. `vouchers` is a strict store (`sqlStore`), never KV: a voucher is money. */
export const sellVoucher = async (vouchers: DocStore<StoredVoucher>, amount: number): Promise<Voucher> => {
  const { voucher } = issueVoucher({ amount, currency: "EUR", now: Date.now(), validityDays: 3 * 365 });
  await vouchers.put(voucher.code, { ...voucher, requests: [] }, { expectedVersion: 0 }); // create only: a code is never overwritten
  return voucher; // `issueVoucher` also returns an `event` for your audit log
};

export interface TillRequest {
  readonly code: string;
  readonly amount: number;
  /** One id per sale, made by the till. A retry sends the same id and is not charged again. */
  readonly requestId: string;
}

/** Take `amount` off at the till. Two tills at the same moment: `update` runs the second one again on the new balance. */
export const payWithVoucher = async (vouchers: DocStore<StoredVoucher>, { code, amount, requestId }: TillRequest): Promise<number> => {
  const saved = await update(vouchers, code, (voucher) => {
    if (voucher === undefined) return fail({ code: "voucher_unknown", status: 404, message: "No such voucher.", fix: "Check the code." });
    if (voucher.requests.includes(requestId)) return voucher;
    const { voucher: next } = redeem(voucher, amount, Date.now(), requestId); // partial redemption, expiry checked
    return { ...next, requests: [...voucher.requests, requestId] };
  });
  return saved.doc.balance;
};
