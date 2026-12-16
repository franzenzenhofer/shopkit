/**
 * Headless end-to-end checkout in the terminal, against the live FranzPay play-money API (no real money, no secrets).
 * Run `npm run build` once, then: node examples/terminal-checkout.ts   (Node 22+ strips the types)
 * Every step prints what it did. Nothing is stored and no mail is sent: this shows how the modules fit together.
 */
import { addItem, cartTotals, emptyCart } from "@franzai/shopkit/cart";
import { newId } from "@franzai/shopkit/codes";
import {
  confirmPayment, createFranzPay, createTestMerchant, newTestBuyer, payWithTestCard,
} from "@franzai/shopkit/franzpay";
import { buildInvoice, checkInvoice, invoiceText } from "@franzai/shopkit/invoices";
import { renderTemplate } from "@franzai/shopkit/mail";
import { formatMoney } from "@franzai/shopkit/money";
import { transition, type OrderState } from "@franzai/shopkit/orders";
import { applyPromotion, type Promotion } from "@franzai/shopkit/promotions";
import { issueVoucher } from "@franzai/shopkit/vouchers";

const CURRENCY = "FES";
const money = (cents: number): string => formatMoney(cents, { currency: CURRENCY });
const mask = (secret: string): string => `${secret.slice(0, 8)}...(masked)`;
const print = (line: string): void => void process.stdout.write(`${line}\n`);
let step = 0;
const show = (title: string, ...details: readonly string[]): void => {
  step += 1;
  print(`\n[${step}] ${title}`);
  details.forEach((line) => print(`    ${line}`));
};

// 1. Two fresh "(Test)" accounts. FranzPay allows about 40 signups per hour per IP address (HTTP 429 beyond that).
const merchant = await createTestMerchant({ name: "Terminal Shop" });
const buyer = await newTestBuyer();
show("Test merchant and test buyer created",
  `merchant ${merchant.name} ${merchant.accountId}, secret key ${mask(merchant.secretKey)}`,
  `buyer    ${buyer.name} ${buyer.accountId}, card ${buyer.card.number.slice(0, 4)} **** **** ****`);

// 2. A cart with two items. Prices are gross cents; VAT rates are basis points (1000 = 10 %, 2000 = 20 %).
const cart = addItem(addItem(emptyCart(),
  { id: "tea", name: "Green tea 100 g", unitPrice: 890, rateBp: 1000 }, 2),
{ id: "pot", name: "Cast iron teapot", unitPrice: 4900, rateBp: 2000 });
const totals = cartTotals(cart);
show("Cart built (2 items) and totalled with VAT split",
  ...totals.lines.map((l) => `${l.quantity} x ${l.name}: gross ${money(l.gross)} = net ${money(l.net)} + VAT ${money(l.vat)} (${l.rateBp / 100} %)`),
  ...totals.byRate.map((r) => `VAT table ${r.rateBp / 100} %: net ${money(r.net)}, VAT ${money(r.vat)}, gross ${money(r.gross)}`),
  `cart total: gross ${money(totals.gross)} = net ${money(totals.net)} + VAT ${money(totals.vat)}`);

// 3. A promotion: 10 % off. The clock is passed in. The discount is spread over the lines and VAT is recomputed.
const promotion: Promotion = { code: "WELCOME10", kind: "percent", value: 10 };
const promo = applyPromotion(totals, promotion, { now: Date.now() });
if (!promo.ok) throw new Error(promo.message);
show(`Promotion ${promotion.code} applied`,
  `discount ${money(promo.discount)}, new total: gross ${money(promo.gross)} = net ${money(promo.net)} + VAT ${money(promo.vat)}`);

// 4. The order id and the order state (your own store would save this before the buyer is sent to pay).
const orderId = newId("ord");
let order: OrderState & { readonly id: string } = { id: orderId, status: "pending", total: promo.gross, refunded: 0 };
order = transition(order, { type: "request_payment" });
show("Order created", `id ${order.id}, status ${order.status}, total ${money(order.total)}`);

// 5. Checkout session. One line item per discounted line, so the session total equals the order total exactly.
const franzpay = createFranzPay({ secretKey: merchant.secretKey });
const lineItems = totals.lines.map((line, index) => ({
  name: `${line.quantity} x ${line.name}`, unit_amount: promo.lines[index]?.gross ?? line.gross, quantity: 1,
}));
const session = await franzpay.createCheckoutSession({
  lineItems, clientReferenceId: order.id, idempotencyKey: `checkout-${order.id}`,
  successUrl: `https://shop.example.com/orders/${order.id}?from=pay`,
  cancelUrl: `https://shop.example.com/orders/${order.id}?from=cancel`,
});
show("Checkout session created", `id ${session.id}, status ${session.status}, ${session.payment_status}, amount ${money(session.amount_total)}`);

// 6. The buyer pays with the play card (in a real shop the buyer does this on the page at session.url).
const paid = await payWithTestCard({ sessionId: session.id, card: buyer.card });
show("Buyer paid with the test card", `payment_status ${paid.payment_status}`);

// 7. Never trust the redirect: re-fetch the session with the secret key and compare amount and reference.
const confirmed = await confirmPayment(franzpay, session.id, { amount: order.total, reference: order.id });
order = transition(order, { type: "pay" });
show("Payment confirmed, order moved to paid", `session ${confirmed.id} ${confirmed.payment_status}, payment ${String(confirmed.payment)}`,
  `order status ${order.status}`);

// 8. A gift voucher as an add-on. The audit event is what you would append to your log.
const { voucher, event } = issueVoucher({ amount: 2500, currency: CURRENCY, now: Date.now(), validityDays: 365 });
show("Voucher issued", `code ${voucher.code}, value ${money(voucher.initial)}, status ${voucher.status}, event ${event.type}`);

// 9. Confirmation mail text. Printed only: sending needs a transport (see @franzai/shopkit/mail).
const text = renderTemplate(
  "Hi {{name}},\nthank you for your order {{order}}. We received {{total}} (incl. {{vat}} VAT).\nYour voucher code: {{voucher}}\n",
  { name: "Ana", order: order.id, total: money(order.total), vat: money(promo.vat), voucher: voucher.code });
show("Confirmation mail rendered (not sent)", ...text.trimEnd().split("\n").map((line) => `| ${line}`));

// 10. Invoice data from the discounted lines, checked against the Austrian invoice rules.
const invoice = buildInvoice({
  seller: { name: "Terminal Shop GmbH", address: "Example Street 1\n1010 Vienna\nAustria", vatId: "ATU12345678" },
  buyer: { name: "Ana Example", address: "Sample Road 2\n8010 Graz\nAustria" },
  number: "INV-2026-000001", issueDate: "2026-12-16", deliveryDate: "2026-12-16", currency: CURRENCY,
  vatTotalEur: promo.vat, // non-EUR invoices must show the VAT in EUR; play money counts 1:1 here
  lines: totals.lines.map((line, index) => ({
    id: line.id, description: `${line.name} (${line.quantity} pcs, after discount)`, quantity: 1,
    unitGross: promo.lines[index]?.gross ?? line.gross, rateBp: line.rateBp,
  })),
});
const issues = checkInvoice(invoice);
show(`Invoice ${invoice.number} built, ${issues.length} rule issues`,
  ...issues.map((issue) => `issue ${issue.field}: ${issue.message} (${issue.rule})`),
  `totals: gross ${money(invoice.totals.gross)} = net ${money(invoice.totals.net)} + VAT ${money(invoice.totals.vat)}`,
  ...invoiceText(invoice).trimEnd().split("\n").map((line) => `| ${line}`));

print("\nDone: the order is paid, the voucher issued, the mail rendered, the invoice built.");
