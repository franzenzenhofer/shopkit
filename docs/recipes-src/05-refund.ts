import { createFranzPay } from "../../src/franzpay/index.ts";
import { canRefund, refundableAmount, transition } from "../../src/orders/index.ts";
import type { OrderState } from "../../src/orders/index.ts";

interface ShopOrder extends OrderState {
  readonly id: string;
  /** The `pi_...` id you saved from the paid session (`session.payment`). */
  readonly paymentId: string;
}

const franzpay = createFranzPay({ secretKey: env.FRANZPAY_SECRET_KEY });

/**
 * `save` writes the order with the version you loaded (`orders.put(id, next, { expectedVersion })`). It runs BEFORE the
 * money moves: of two refunds at the same moment the second one fails there and pays nothing out.
 */
export const refundOrder = async (
  order: ShopOrder, requested: number, save: (next: ShopOrder) => Promise<unknown>,
): Promise<ShopOrder> => {
  if (!canRefund(order)) return order;
  const amount = Math.min(requested, refundableAmount(order));
  const next = transition(order, { type: "refund", amount }); // checks the amount BEFORE any money moves
  await save(next);
  // `refunded` is part of the key: a retry stays one refund, a second refund of the same amount is a new one
  const idempotencyKey = `refund-${order.id}-${order.refunded}-${amount}`;
  await franzpay.createRefund({ payment: order.paymentId, amount, reason: "requested_by_customer", idempotencyKey });
  // if createRefund throws, the order says refunded but the money may still be there: send the same call again (same key),
  // or let `reconcile` find it (refund_mismatch)
  return next; // partially_refunded or refunded
};
