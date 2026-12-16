# Recipes: composing shopkit

Short compositions for coding agents. They show how the modules fit together; the pages, the data model and the
wording are yours. All amounts are integer cents.

## 1. Cart to FranzPay checkout (any server: Workers, Node, Deno)
```ts
import { addItem, cartTotals, emptyCart } from "@franzai/shopkit/cart";
import { newId } from "@franzai/shopkit/codes";
import { createFranzPay } from "@franzai/shopkit/franzpay";

const franzpay = createFranzPay({ secretKey: env.FRANZPAY_SECRET_KEY });
const cart = addItem(emptyCart(), { id: "tea", name: "Green tea", unitPrice: 890, rateBp: 1000 }, 2);
const totals = cartTotals(cart);
const orderId = newId("ord");
// save { orderId, lines: totals.lines, gross: totals.gross, status: "awaiting_payment" } in YOUR store first
const session = await franzpay.createCheckoutSession({
  lineItems: cart.lines.map((l) => ({ name: l.name, unit_amount: l.unitPrice, quantity: l.quantity })),
  clientReferenceId: orderId,
  successUrl: `https://shop.example.com/orders/${orderId}?from=pay`,
  cancelUrl: `https://shop.example.com/orders/${orderId}?from=cancel`,
  idempotencyKey: `checkout-${orderId}`,
});
// redirect the buyer to session.url
```

## 2. Mark paid only after FranzPay confirms (success page AND webhook)
```ts
import { confirmPayment, verifyWebhook } from "@franzai/shopkit/franzpay";
import { transition } from "@franzai/shopkit/orders";

// webhook: verify the signature, then confirm with FranzPay itself
const event = await verifyWebhook({ payload: await request.text(), header: request.headers.get("FranzPay-Signature"),
  secret: env.FRANZPAY_WEBHOOK_SECRET });
// event.data holds the session; load YOUR order by its client_reference_id, then:
await confirmPayment(franzpay, sessionId, { amount: order.gross, reference: order.id }); // throws if not paid/wrong
const paid = transition(order, { type: "pay" });          // illegal transitions throw with a fix
// save `paid`; run this idempotently (the same session may arrive twice: webhook + success page)
```

## 3. Sell vouchers
```ts
import { issueVoucher, redeem } from "@franzai/shopkit/vouchers";

const { voucher, event } = issueVoucher({ amount: 5000, currency: "EUR", now: Date.now(), validityDays: 3 * 365 });
// store voucher + event (audit log); later at the till:
const after = redeem(voucher, 1250, Date.now());          // { voucher, event }; partial redemption, expiry checked
```

## 4. Bank transfer as a second payment method
```ts
import { bankInstructions, matchTransfer, transferReference } from "@franzai/shopkit/bank-transfer";

const reference = transferReference(order.number);
const instructions = bankInstructions({ iban: "AT61 1904 3002 3457 3201", bic: "BKAUATWW", holder: "My Shop",
  amount: order.gross, reference, dueDays: 14 });
// show/mail the instructions; when the transfer arrives an admin enters the amount:
const match = matchTransfer({ amount: order.gross, reference }, { amount: received, reference });
// match.ok -> transition(order, { type: "pay" })
```

## 5. Refund
```ts
import { canRefund, refundableAmount, transition } from "@franzai/shopkit/orders";

if (canRefund(order)) {
  const amount = Math.min(requested, refundableAmount(order));
  await franzpay.createRefund({ payment: order.paymentId, amount, reason: "requested_by_customer",
    idempotencyKey: `refund-${order.id}-${amount}` });
  const updated = transition(order, { type: "refund", amount }); // partially_refunded or refunded
}
```

## 6. Transactional mail
```ts
import { cloudflareTransport, renderTemplate } from "@franzai/shopkit/mail";

const text = renderTemplate("Hi {{name}}, your order {{order}} is paid.", { name: "Ana", order: order.number });
await cloudflareTransport(env.EMAIL).send({ from: "shop@example.com", to: buyerEmail,
  subject: `Order ${order.number}`, text });
```

## 7. An AI helper that may not move money alone
```ts
import { createOpenRouter, defineTool, guardMoneyAction, runAgent } from "@franzai/shopkit/ai";

const refundTool = guardMoneyAction({ limit: 2500, amountOf: (args) => args.amount })(defineTool({
  name: "refund_order", description: "Refund part of an order",
  parameters: { type: "object", required: ["orderId", "amount"],
    properties: { orderId: { type: "string" }, amount: { type: "integer", minimum: 1 } } },
  run: async (args) => refund(args.orderId, args.amount),
}));
const result = await runAgent({ client: createOpenRouter({ apiKey: env.OPENROUTER_API_KEY }),
  system: "You are the shop's support agent.", messages: [{ role: "user", content: question }], tools: [refundTool] });
```
Check every function's exact signature in `llms.md` before you copy a recipe.
