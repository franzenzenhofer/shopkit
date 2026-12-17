import { createFranzPay } from "../../src/franzpay/index.ts";
import { canRefund, refundableAmount, transition } from "../../src/orders/index.ts";
import type { OrderState } from "../../src/orders/index.ts";

interface ShopOrder extends OrderState {
  readonly id: string;
  /** The `pi_...` id you saved from the paid session (`session.payment`). */
  readonly paymentId: string;
}

const franzpay = createFranzPay({ secretKey: env.FRANZPAY_SECRET_KEY });

export const refundOrder = async (order: ShopOrder, requested: number): Promise<ShopOrder> => {
  if (!canRefund(order)) return order;
  const amount = Math.min(requested, refundableAmount(order));
  // `refunded` is part of the key: a retry stays one refund, a second refund of the same amount is a new one
  const idempotencyKey = `refund-${order.id}-${order.refunded}-${amount}`;
  await franzpay.createRefund({ payment: order.paymentId, amount, reason: "requested_by_customer", idempotencyKey });
  return transition(order, { type: "refund", amount }); // partially_refunded or refunded
};
