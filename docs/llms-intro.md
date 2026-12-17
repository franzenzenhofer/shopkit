# @franzai/shopkit: guide for coding agents

shopkit is a library of small, pure TypeScript functions for building an online shop. It does the parts that are easy
to get wrong (money in cents, VAT that adds up, readable codes, voucher balances, order states, payment confirmation,
webhook signatures, raw emails, retries, CSV exports, AI tools). It contains NO user interface, NO pages, NO
framework, NO database and NO shop flow: the shop, its look, its data model and its wording are yours to design.

## Install and import
- Install: `npm install --allow-remote=all https://github.com/franzenzenhofer/shopkit/releases/latest/download/shopkit.tgz`
  (npm 12 refuses URL installs without the flag: `EALLOWREMOTE`), or a local copy: `npm install ./shopkit.tgz`.
- ES modules only: the project needs `"type": "module"` in `package.json` (`npm pkg set type=module`).
- Import one module by subpath: `import { splitGross } from "@franzai/shopkit/tax";`
  or several as namespaces: `import { money, cart, franzpay } from "@franzai/shopkit";`
- Runs unchanged in Node 20+, Cloudflare Workers, Deno and the browser. Zero runtime dependencies.

## Rules the whole kit follows
- Money is always integer cents (`1250` = 12,50). Never use floats for money. Format only for display.
- Functions are pure: state in, new state out. Nothing is stored for you. You decide where carts, orders and vouchers
  live (memory, KV, D1, SQLite, a JSON file) and you save what the functions return.
- Anything with I/O is passed in: `fetch`, `now` (milliseconds unless a README says otherwise), `random`, a counter
  store. That keeps your tests real and your code portable.
- Errors are `KitError` with `code`, `message` and `fix` (`err.toJSON()` gives an API answer). Read the `fix`.

## Payments with FranzPay (play money, FES)
FranzPay (https://franzpay.franzai.com, docs https://franzpay.franzai.com/llms.txt) is a Stripe-shaped play-money
provider. The safe pattern, all in module `franzpay`:
1. `createCheckoutSession` with your line items, `successUrl`, `cancelUrl` and your order id as `clientReferenceId`.
2. Send the buyer to `session.url`.
3. When the buyer comes back, or a webhook arrives (`verifyWebhook`), call `confirmPayment` (it re-fetches the session
   with your secret key and checks paid, amount and reference). Only then mark the order paid. Never trust the redirect.

FranzPay limits that your checkout must respect: every line has `unit_amount` of at least 1 cent (an order discounted
to 0 needs no payment: mark it paid yourself, never open a session), at most 20 lines, line names up to 120 characters,
quantity 1 to 100, at most 1,000,000 cents in total. A discount lowers the line amounts you send, there is no discount field.
Put `{CHECKOUT_SESSION_ID}` into `successUrl`: FranzPay fills in the session id for `confirmPayment`.

## How to use this guide
Each section below is one module: what it is for, every export, short examples. Compose them in your own code.
