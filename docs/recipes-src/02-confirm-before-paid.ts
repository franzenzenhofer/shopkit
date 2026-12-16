import { confirmPayment, createFranzPay, verifyWebhook } from "../../src/franzpay/index.ts";
import { transition } from "../../src/orders/index.ts";
import type { OrderState } from "../../src/orders/index.ts";

interface ShopOrder extends OrderState {
  readonly id: string;
}

const franzpay = createFranzPay({ secretKey: env.FRANZPAY_SECRET_KEY });

/** Webhook: verify the signature, then confirm with FranzPay itself. `order` is the one YOU loaded for this event. */
export const onWebhook = async (request: Request, order: ShopOrder): Promise<ShopOrder> => {
  const event = await verifyWebhook({
    payload: await request.text(),
    header: request.headers.get("FranzPay-Signature"),
    secret: env.FRANZPAY_WEBHOOK_SECRET,
  });
  // event.data.object.id is the checkout session id; the session's client_reference_id is YOUR order id
  await confirmPayment(franzpay, event.data.object.id, { amount: order.total, reference: order.id }); // throws if not paid / wrong
  return transition(order, { type: "pay" }); // illegal transitions throw with a fix
  // save the result; run this idempotently (the same session may arrive twice: webhook + success page)
};
