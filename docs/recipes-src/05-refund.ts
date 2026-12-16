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
  await franzpay.createRefund({
    payment: order.paymentId, amount, reason: "requested_by_customer", idempotencyKey: `refund-${order.id}-${amount}`,
  });
  return transition(order, { type: "refund", amount }); // partially_refunded or refunded
};
