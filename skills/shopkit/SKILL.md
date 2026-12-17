---
name: shopkit
description: Build an online shop with @franzai/shopkit: carts, VAT, vouchers, orders, FranzPay play-money payments, bank transfer, mail, invoices, shipping, SEO. Use when the user wants to build, extend or test a web shop, checkout or payment flow.
---

# Building a shop with @franzai/shopkit

1. Install (not on the npm registry): `npm install --allow-remote=all https://github.com/franzenzenhofer/shopkit/releases/latest/download/shopkit.tgz`,
   or a local copy of `shopkit.tgz`. The project needs `"type": "module"` in `package.json`.
2. Read `node_modules/@franzai/shopkit/docs/llms.md` once, then `docs/recipes.md`. Use the exact signatures there.
3. Set up payments: `npx shopkit franzpay-setup --name "<shop name>"` (writes test keys to `.env`), then
   `npx shopkit doctor`. Make sure `.env` is in `.gitignore`. Never print or commit keys.
4. Design the shop yourself with the user (pages, data model, look). The kit only supplies functions.
5. Rules that prevent the usual bugs:
   - integer cents for all money; `tax.splitGross` for VAT; `promotions.applyPromotion` for discounts;
   - order changes only through `orders.transition` (illegal steps throw with a `fix`);
   - mark paid only after `franzpay.confirmPayment` or a webhook checked with `verifyWebhook`, idempotently;
   - every `KitError` has `code`, `message` and `fix`: act on the `fix`.
6. Test for real: pay with the FranzPay test card (`franzpay.payWithTestCard`), check the order becomes paid.
