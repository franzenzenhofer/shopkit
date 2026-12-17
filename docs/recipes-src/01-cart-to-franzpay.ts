import { addItem, cartTotals, emptyCart } from "../../src/cart/index.ts";
import { newId } from "../../src/codes/index.ts";
import { fail } from "../../src/errors/index.ts";
import { createFranzPay } from "../../src/franzpay/index.ts";

const franzpay = createFranzPay({ secretKey: env.FRANZPAY_SECRET_KEY });

export const startCheckout = async () => {
  const cart = addItem(emptyCart(), { id: "tea", name: "Green tea", unitPrice: 890, rateBp: 1000 }, 2);
  const totals = cartTotals(cart);
  const orderId = newId("ord");
  // the shape recipes 2, 4, 5 and 9 work on (an OrderState plus your own fields)
  const order = { id: orderId, lines: totals.lines, total: totals.gross, refunded: 0, status: "awaiting_payment" as const };
  // save `order` in YOUR store first
  const session = await franzpay.createCheckoutSession({
    lineItems: cart.lines.map((l) => ({ name: l.name, unit_amount: l.unitPrice, quantity: l.quantity })),
    clientReferenceId: orderId,
    // FranzPay replaces {CHECKOUT_SESSION_ID}: the success page then knows which session to confirm (recipe 2)
    successUrl: `https://shop.example.com/orders/${orderId}?session_id={CHECKOUT_SESSION_ID}`,
    cancelUrl: `https://shop.example.com/orders/${orderId}?from=cancel`,
    idempotencyKey: `checkout-${orderId}`,
  });
  const url = session.url ?? fail({ code: "no_checkout_url", message: "FranzPay returned no checkout URL.", fix: "Retry." });
  return { order, url }; // redirect the buyer to `url`
};
