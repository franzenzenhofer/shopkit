# Changelog

## 0.3.0
Security review. Each item has a test in `test/security-*.test.ts`. Items marked (!) can need a change in your code.
- `cart`: new `repriceCart` for carts that were in the browser; `cartTotals` refuses negative and fractional quantities.
- `ai`: (!) `guardMoneyAction` adds up all amounts of one guard, and a call without an amount needs approval. Input checks no
  longer let names such as `constructor` through.
- `auth`: (!) values can be signed for one `purpose`; magic links are, so links sent before the update stop working.
  (!) Times must be unix seconds, milliseconds are refused. `clearCookie` takes the domain.
- New module `time`: one clock check for the whole kit. A missing or broken time throws everywhere.
- `promotions`: (!) a use limit needs its count in `usage`. `inventory`: all pieces of one order are held until the same moment.
- `approvals`: (!) an action without any number needs approval. `jobs`: a job that crashes every time ends as `dead`.
- `franzpay`, `orders`: (!) only a missing `amount` key refunds everything; `amount: undefined` is refused. `confirmPayment`
  refuses empty expectations, broken ids are refused, https only.
- `http`: (!) `errorResponse` hides internal errors, `report` logs them. `cors` keeps `Vary`.
- `privacy`: nested fields, optional `secret` for the codes. (!) A personal field the plan forgot throws, and so does data that is not plain.
- `mail`: (!) `httpMailboxTransport` delivers only to its `domains`. Both transports check headers.
- `search`: texts above 200 characters are refused. `invoices`: a line is credited once, one IBAN check with `checkout`.
- `reconcile`: payments listed twice, split payments and refunds above the payment.
- CLI: `.env` values must be one line, the file is readable by you only.
- Recipes 2, 3, 5, 7, 8, 9 and 10: late and cancelled payments, vouchers at two tills, own orders only, strict stores. Copied one of them? Copy it again.

## 0.2.1
- Recipe 5 (refund): two partial refunds of the same amount are two refunds. Before, the second one reused the first
  idempotency key: the shop booked it, FranzPay did not refund it. Copied the recipe? Add `order.refunded` to the key.
- Recipes 1, 2, 4, 5 and 9 share one order shape; 2 and 4 are safe to run twice; the success page gets the session id.
- `shopkit doctor`: a missing webhook secret is fine. `shopkit franzpay-setup`: adds a webhook to existing keys, checks
  the webhook URL before signing up, and writes every key as soon as it exists.
- `reconcile` accepts every status of the `orders` module: a paid order still `awaiting_payment` is reported.
- Docs: install command for npm 12, ES modules, FranzPay checkout limits.

## 0.2.0
- Added FranzPay setup and testing helpers (test merchant, test buyer, webhook endpoint, pay with test card).
- Added the CLI: `shopkit franzpay-setup` and `shopkit doctor`.
- Added modules: `store`, `http`, `catalog`, `inventory`, `search`, `shipping`, `checkout`, `i18n`, `invoices`, `seo`.
- Added docs and tooling for coding agents: `docs/recipes.md`, an example, `docs/AGENTS-snippet.md` and the
  `skills/shopkit/SKILL.md` skill.
- Renamed the mail transport to `httpMailboxTransport`.
- Tests read secrets from environment variables only (`.env.test` is loaded by the test setup).
- Fixed 24 correctness bugs found in a review of the 0.1 modules, each with a test: rounding of negative amounts,
  refunds above the paid amount, NaN clocks skipping expiry, unsafe integers, unbalanced journal lines, cookie and
  CSRF edge cases, CSV category lookup. `bankInstructions` now validates IBAN and BIC.
- `seo.productJsonLd` output validated in Google's Rich Results Test (Product snippets, Merchant listings, Review
  snippets).
- `examples/terminal-checkout.ts`: the whole chain from cart to paid order, voucher and invoice in the terminal.

## 0.1.0
- Initial modules: `money`, `tax`, `cart`, `promotions`, `codes`, `vouchers`, `orders`, `franzpay`, `bank-transfer`,
  `crypto`, `auth`, `mail`, `jobs`, `reconcile`, `accounting`, `privacy`, `approvals`, `ai`, `analytics`.
