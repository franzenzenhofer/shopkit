import { fail } from "../../src/errors/index.ts";
import { confirmPayment, createFranzPay } from "../../src/franzpay/index.ts";
import { franzpayWebhookHandler } from "../../src/http/index.ts";
import { allowedEvents, transition } from "../../src/orders/index.ts";
import type { OrderState } from "../../src/orders/index.ts";
import { kvStore, update } from "../../src/store/index.ts";
import type { KvNamespaceLike } from "../../src/store/index.ts";

interface ShopOrder extends OrderState {
  readonly id: string;
}

interface Env {
  readonly FRANZPAY_SECRET_KEY: string;
  readonly FRANZPAY_WEBHOOK_SECRET: string;
  readonly ORDERS: KvNamespaceLike;
}

const missing = (what: string): never => fail({ code: "webhook_unknown_order", message: `No order for ${what}.`,
  fix: "Check that checkout sessions are created with clientReferenceId = your order id." });

export default {
  fetch: (request: Request, env: Env): Promise<Response> => {
    const franzpay = createFranzPay({ secretKey: env.FRANZPAY_SECRET_KEY });
    const orders = kvStore<ShopOrder>(env.ORDERS, { prefix: "orders:" });
    return franzpayWebhookHandler({
      secret: env.FRANZPAY_WEBHOOK_SECRET,
      onEvent: async (event) => {
        if (event.type !== "checkout.session.completed") return;
        const sessionId = event.data.object.id;
        const reference = (await franzpay.getCheckoutSession(sessionId)).client_reference_id ?? missing(sessionId);
        const order = (await orders.get(reference))?.doc ?? missing(reference);
        await confirmPayment(franzpay, sessionId, { amount: order.total, reference }); // throws: FranzPay retries
        // idempotent: a second delivery finds the order already paid and changes nothing
        await update(orders, reference, (current) =>
          current === undefined ? missing(reference)
            : allowedEvents(current).includes("pay") ? transition(current, { type: "pay" }) : current);
      },
    })(request);
  },
};
