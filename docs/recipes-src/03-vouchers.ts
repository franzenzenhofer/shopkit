import { issueVoucher, redeem } from "../../src/vouchers/index.ts";

const { voucher, event } = issueVoucher({ amount: 5000, currency: "EUR", now: Date.now(), validityDays: 3 * 365 });
// store voucher + event (audit log); later at the till:
const after = redeem(voucher, 1250, Date.now(), "till 1"); // { voucher, event }; partial redemption, expiry checked

export const balanceAfter = after.voucher.balance; // 3750
export const issued = event;
