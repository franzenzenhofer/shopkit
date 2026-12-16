# Changelog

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
