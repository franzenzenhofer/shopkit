import { fail } from "../../src/errors/index.ts";
import { confirmPayment, createFranzPay } from "../../src/franzpay/index.ts";
import { franzpayWebhookHandler } from "../../src/http/index.ts";
import { allowedEvents, transition } from "../../src/orders/index.ts";
import type { OrderState } from "../../src/orders/index.ts";
import { sqlStore, update } from "../../src/store/index.ts";
import type { D1Like } from "../../src/store/index.ts";

interface ShopOrder extends OrderState {
  readonly id: string;
  /** Set when paid; recipe 5 needs it for refunds. */
  readonly paymentId?: string | null;
}

interface Env {
  readonly FRANZPAY_SECRET_KEY: string;
  readonly FRANZPAY_WEBHOOK_SECRET: string;
  readonly DB: D1Like;
}

const missing = (what: string): never => fail({ code: "webhook_unknown_order", message: `No order for ${what}.`,
  fix: "Check that checkout sessions are created with clientReferenceId = your order id." });

/** Cancelled while the buyer was on the payment page: the money is there, so a person must hear about it. */
const paidButClosed = (order: ShopOrder, payment: string | null): never => fail({ code: "paid_but_closed", status: 409, internal: true,
  message: `Order ${order.id} is ${order.status}, but ${String(payment)} was paid.`, fix: "Refund it (recipe 5) or reopen the order." });

export default {
  fetch: (request: Request, env: Env): Promise<Response> => {
    const franzpay = createFranzPay({ secretKey: env.FRANZPAY_SECRET_KEY });
    const orders = sqlStore<ShopOrder>(env.DB, { table: "shop_orders" }); // strict versions: orders are money, KV would lose one of two changes
    return franzpayWebhookHandler({
      secret: env.FRANZPAY_WEBHOOK_SECRET,
      onEvent: async (event) => {
        if (event.type !== "checkout.session.completed") return;
        const sessionId = event.data.object.id;
        const reference = (await franzpay.getCheckoutSession(sessionId)).client_reference_id ?? missing(sessionId);
        const order = (await orders.get(reference))?.doc ?? missing(reference);
        const { payment } = await confirmPayment(franzpay, sessionId, { amount: order.total, reference }); // throws: FranzPay retries
        await update(orders, reference, (current) => {
          if (current === undefined) return missing(reference);
          if (current.paymentId != null) return current; // a second delivery changes nothing
          return allowedEvents(current).includes("pay")
            ? { ...transition(current, { type: "pay" }), paymentId: payment } : paidButClosed(current, payment);
        });
      },
    })(request);
  },
};
