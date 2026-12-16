import { addItem, cartTotals, emptyCart } from "../../src/cart/index.ts";
import { newId } from "../../src/codes/index.ts";
import { fail } from "../../src/errors/index.ts";
import { createFranzPay } from "../../src/franzpay/index.ts";

const franzpay = createFranzPay({ secretKey: env.FRANZPAY_SECRET_KEY });

export const startCheckout = async () => {
  const cart = addItem(emptyCart(), { id: "tea", name: "Green tea", unitPrice: 890, rateBp: 1000 }, 2);
  const totals = cartTotals(cart);
  const orderId = newId("ord");
  const order = { orderId, lines: totals.lines, gross: totals.gross, status: "awaiting_payment" };
  // save `order` in YOUR store first
  const session = await franzpay.createCheckoutSession({
    lineItems: cart.lines.map((l) => ({ name: l.name, unit_amount: l.unitPrice, quantity: l.quantity })),
    clientReferenceId: orderId,
    successUrl: `https://shop.example.com/orders/${orderId}?from=pay`,
    cancelUrl: `https://shop.example.com/orders/${orderId}?from=cancel`,
    idempotencyKey: `checkout-${orderId}`,
  });
  const url = session.url ?? fail({ code: "no_checkout_url", message: "FranzPay returned no checkout URL.", fix: "Retry." });
  return { order, url }; // redirect the buyer to `url`
};
