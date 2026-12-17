# shopkit

shopkit is a library of small, pure TypeScript functions for building an online shop: money in integer cents, VAT that
adds up, carts, catalog, stock, codes and vouchers, order states, FranzPay play-money payments, mail, invoices,
shipping, SEO, jobs, accounting and AI tools. It has no UI, no pages, no framework, no database and no shop flow. You
design the shop; shopkit does the parts that are easy to get wrong. Zero runtime dependencies, MIT licence.

FranzPay (https://franzpay.franzai.com) is a play-money payment provider. It moves play money only, no real payments.

## Install
shopkit is not on npm. Install it from the GitHub release:
```
npm pkg set type=module   # the kit is ES modules only
npm install --allow-remote=all https://github.com/franzenzenhofer/shopkit/releases/latest/download/shopkit.tgz
```
Import one module by subpath, or several as namespaces:
```ts
import { splitGross } from "@franzai/shopkit/tax";
import { cart, franzpay } from "@franzai/shopkit";
```

## Quick example
```ts
import { addItem, cartTotals, emptyCart } from "@franzai/shopkit/cart";
import { createFranzPay } from "@franzai/shopkit/franzpay";

const cart = addItem(emptyCart(), { id: "mug", name: "Mug", unitPrice: 1250, rateBp: 2000 }, 2); // 12.50 incl. 20 % VAT
const totals = cartTotals(cart); // gross 2500, net + vat always equals gross

const fp = createFranzPay({ secretKey: process.env.FRANZPAY_SECRET_KEY! });
const session = await fp.createCheckoutSession({
  lineItems: cart.lines.map((l) => ({ name: l.name, unit_amount: l.unitPrice, quantity: l.quantity })),
  successUrl: "https://example.com/thanks", cancelUrl: "https://example.com/cart",
  clientReferenceId: "order-1001", idempotencyKey: "order-1001",
});
// Send the buyer to session.url. When they return, or a webhook arrives, call franzpay.confirmPayment before
// marking the order paid. Never trust the redirect.
```

## CLI
```
npx shopkit franzpay-setup --name "My Shop" --webhook-url https://example.com/franzpay/webhook
npx shopkit doctor
```
`franzpay-setup` signs up a "(Test)" merchant and a test buyer and appends the keys and the buyer's play card to
`.env` (secrets are never printed). `doctor` checks Node, your FranzPay key, the webhook secret and, if set,
`OPENROUTER_API_KEY`. FranzPay allows about 40 signups per hour per IP address. `franzpay-setup` with `--webhook-url` on an
existing `.env` only adds the webhook.

## Modules
Every export with an example: `docs/llms.md` (in the package too).

**Money and tax**
- `money`: integer cents, formatting and parsing.
- `tax`: VAT on gross amounts in basis points, per line and per rate, voucher VAT rules.
- `promotions`: promotion codes as data: percent or fixed, validity window, minimum order, use limits.
- `vouchers`: gift voucher and store credit balances, state in, new state and audit event out.

**Shop**
- `cart`: immutable cart as plain data, totals with VAT.
- `catalog`: products with options, one SKU and price per variant, sale prices, price lists, availability.
- `inventory`: stock per SKU with time-limited reservations; stock never goes below zero.
- `search`: text search over plain objects with umlauts, prefixes, one typo, filters, sorting, cursor pagination.
- `store`: tiny async document store with versions; memory, Cloudflare KV, Cloudflare D1 and Web Storage adapters.
- `orders`: order state machine with an explicit table of allowed transitions.
- `shipping`: shipping countries, rates and delivery calendar with holidays.
- `checkout`: checkout form validation for contact, address, VAT ID and bank details.
- `codes`: readable codes, prefixed ids, document numbers, gap-free counter.
- `http`: helpers on standard `Request` and `Response`; `errorResponse` turns a `KitError` into an answer.
- `i18n`: locale negotiation, translator and number/date formatting.
- `seo`: slugs, canonical URLs, sitemap, robots.txt, JSON-LD.

**Payments**
- `franzpay`: typed FranzPay client, webhook check, `confirmPayment`, test merchant, test buyer, test card.
- `bank-transfer`: reference, instructions, exact amount matching, overdue check.
- `reconcile`: compares provider payments with your orders and lists every discrepancy with a suggested action.

**Communication**
- `mail`: build, validate, plan and send transactional mail through a transport you pass in.
- `invoices`: invoice and credit note building, checks, text and EPC payment QR data.

**Operations**
- `auth`: signed tokens, magic links, cookies, rate limits, CSRF.
- `crypto`: hashing, HMAC, constant-time compare, random tokens, base64url (Web Crypto only).
- `jobs`: retry schedule, job state machine, idempotency keys.
- `approvals`: human approval policy and state machine for risky actions.
- `privacy`: GDPR anonymise, export one person's data, find data past retention.
- `accounting`: CSV export, booking journal, totals per VAT rate.

**AI and analytics**
- `ai`: OpenRouter chat, tool calls with JSON Schema validation, a tool loop, cost tracking.
- `time`: one clock check for milliseconds and unix seconds.
- `analytics`: funnel, period buckets, forecast, anomalies, FAQ search, budgets.

## For coding agents
Point your agent at these files first:
- `docs/llms.md`: every module, every export, short examples in one guide.
- `docs/recipes.md`: complete flows built from the modules.
- `docs/AGENTS-snippet.md`: paste into your project's `AGENTS.md` or `CLAUDE.md`.
- `skills/shopkit/SKILL.md`: a ready-made agent skill for building a shop with the kit.

## Principles
- Pure functions: state in, new state out. Nothing is stored for you.
- Integer cents for all money. Never floats.
- Zero runtime dependencies. Only Web standard APIs (fetch, crypto.subtle, TextEncoder, URL).
- I/O is passed in (`fetch`, `now`, `random`, `store`), so tests use real values and code stays portable.
- Errors are `KitError` with `code`, `message` and `fix`. Read the `fix`.
- Runs unchanged on Node 20+, Cloudflare Workers, Deno and the browser (the CLI is Node only).

## Running the tests
```
npm install
npm run gates      # typecheck, lint, test, build
npx vitest run test/cart.test.ts
```
Tests use real values and live APIs, no mocks. FranzPay tests need no secrets: they sign up fresh "(Test)" accounts.
Other live tests read these environment variables and skip with a warning when they are missing:
`OPENROUTER_API_KEY`, `MAILBOX_API_URL`, `MAILBOX_API_TOKEN`, `MAILBOX_TEST_ADDRESS`. Put them in a gitignored
`.env.test` in the repo root, one `NAME=value` per line. Never commit keys.

## Licence
MIT. See `LICENSE`.
