import { fail } from "../../src/errors/index.ts";
import { confirmPayment, createFranzPay, verifyWebhook } from "../../src/franzpay/index.ts";
import { allowedEvents, transition } from "../../src/orders/index.ts";
import type { OrderState } from "../../src/orders/index.ts";

interface ShopOrder extends OrderState {
  readonly id: string;
  readonly paymentId?: string | null;
}

const franzpay = createFranzPay({ secretKey: env.FRANZPAY_SECRET_KEY });

/** Success page AND webhook end here. `order` is the one YOU loaded; save the result. Safe to run twice. */
export const confirmAndPay = async (sessionId: string, order: ShopOrder): Promise<ShopOrder> => {
  if (order.paymentId != null) return order; // already paid: a second delivery changes nothing
  const session = await confirmPayment(franzpay, sessionId, { amount: order.total, reference: order.id }); // throws if not paid / wrong
  if (!allowedEvents(order).includes("pay")) { // for example cancelled while the buyer was on the payment page
    fail({ code: "paid_but_closed", status: 409, internal: true, message: `Order ${order.id} is ${order.status}, but ${session.payment} was paid.`,
      fix: "The money is there without an open order: tell a person, then refund it (recipe 5) or reopen the order." });
  }
  return { ...transition(order, { type: "pay" }), paymentId: session.payment }; // recipe 5 needs paymentId for refunds
};

/** Webhook: verify the signature, then confirm with FranzPay itself. `order` is the one YOU loaded for this event. */
export const onWebhook = async (request: Request, order: ShopOrder): Promise<ShopOrder> => {
  const event = await verifyWebhook({
    payload: await request.text(),
    header: request.headers.get("FranzPay-Signature"),
    secret: env.FRANZPAY_WEBHOOK_SECRET,
  });
  if (event.type !== "checkout.session.completed") return order; // only this event carries a session id
  return confirmAndPay(event.data.object.id, order);
};
