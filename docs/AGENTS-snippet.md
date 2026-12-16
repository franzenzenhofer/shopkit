## Shop building blocks: @franzai/shopkit
For any online-shop work in this project, use `@franzai/shopkit` (functional TypeScript, no UI, zero dependencies).
- Before writing shop code, read `node_modules/@franzai/shopkit/docs/llms.md` (all modules, exports, examples) and
  `node_modules/@franzai/shopkit/docs/recipes.md` (how the modules compose).
- Money is integer cents everywhere. Never compute VAT, discounts or refunds by hand: use `tax`, `promotions`,
  `orders`. Never mark an order paid on a redirect: call `franzpay.confirmPayment` (or a verified webhook) first.
- Test payments: `npx shopkit franzpay-setup --name "<shop name>"` writes FranzPay test keys into `.env` (keep `.env`
  out of git), `npx shopkit doctor` checks the setup.
- The kit has no pages, design or data model on purpose: design the shop yourself and store what the functions return.
