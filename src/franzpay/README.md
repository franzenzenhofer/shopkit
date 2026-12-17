# franzpay

Typed client for FranzPay (Stripe-shaped play money, FES), webhook signature check and the "never trust the redirect"
confirmation. Import: `@franzai/shopkit/franzpay`. Amounts are integer cents. All failures are `KitError`
(`franzpay_<code>` for API errors with FranzPay's `message` and `fix`, status = HTTP status).

## createFranzPay({ secretKey, apiBase?, fetch? })
```ts
const fp = createFranzPay({ secretKey: process.env.FRANZPAY_SECRET_KEY! });
```
Defaults: `apiBase` `https://franzpay.franzai.com/v1`, `fetch` globalThis.fetch. A `pk_` key throws `franzpay_bad_key`,
an `apiBase` that is not https (except localhost) `franzpay_bad_api_base`.

- `fp.createCheckoutSession({ lineItems, successUrl, cancelUrl, clientReferenceId, metadata?, idempotencyKey? })`
  -> session with `id`, `url` (send the customer there), `amount_total`. Line item: `{ name, unit_amount, quantity }`.
  Use a stable `idempotencyKey` per order so a retry returns the same session.
- `fp.getCheckoutSession(id)` -> session (`payment_status`, `payment`, `client_reference_id`).
- `isPaid(session)` -> true only when `payment_status === "paid"`.
- `fp.createRefund({ payment, amount?, reason?, idempotencyKey? })` -> refund. `payment` is `session.payment` (`pi_...`).
  Without the `amount` key everything left is refunded; a key with a broken value throws `franzpay_bad_amount`.
- `fp.listEvents({ after?, limit?, type? })` -> `{ data, has_more }`. With `after` oldest first (poll loop: store the
  last id as cursor after fulfilling); without, newest first.
- `fp.listPayments({ startingAfter?, limit? })` -> `{ data, has_more }`, newest first.

## Setup and testing: test accounts, webhook, test buyer
FranzPay signup needs no human. These helpers (runtime-neutral, `fetch` and `apiBase` injectable) create everything a
test or a workshop seat needs. **FranzPay limits signups to about 40 per hour per IP address** (`franzpay_signup_limit`,
HTTP 429): create one merchant and one buyer per test file, never one per test. In a terminal use `npx shopkit
franzpay-setup` (see `cli/README.md`), which writes the same values to `.env`.
```ts
const merchant = await createTestMerchant({ name: "My Shop" });       // "(Test) My Shop": secretKey, publishableKey, accountId
const { secret } = await createWebhookEndpoint(merchant, { url: "https://example.com/hook", events: ["checkout.session.completed"] });
const buyer = await newTestBuyer();                                  // buyer.card = { number, exp_month, exp_year, cvc }
const fp = createFranzPay({ secretKey: merchant.secretKey });
const session = await fp.createCheckoutSession({ ... });
await payWithTestCard({ sessionId: session.id, card: buyer.card });  // pay_with_card; then confirmPayment(...)
```
- `createTestMerchant({ name, apiBase?, fetch? })` -> `{ accountId, secretKey, publishableKey, name }`. Keys are shown once.
- `newTestBuyer({ apiBase?, fetch? })` -> same fields plus `card` (FES play card, number starts 9476).
- `createWebhookEndpoint(merchantOrSecretKey, { url, events, apiBase?, fetch? })` -> `{ id, secret }` (`whsec_...`, for `verifyWebhook`).
- `payWithTestCard({ sessionId, card, apiBase?, fetch? })` -> the paid session (`payment_status: "paid"`). Needs no key.
All fail with `KitError` (`franzpay_<code>`, with FranzPay's `fix`).

## verifyWebhook({ payload, header, secret, toleranceSeconds = 300, now? })
```ts
const event = await verifyWebhook({ payload: rawBody, header: req.headers.get("franzpay-signature"), secret: whsec });
```
`payload` must be the exact raw body. HMAC-SHA256 of `"t.body"`, compared in constant time; `now` in milliseconds.
Returns the parsed event or throws `webhook_signature_missing | _malformed | _invalid | webhook_too_old | webhook_body_invalid`.
`signWebhook(secret, payload, unixSeconds)` builds a valid header (tests, local simulation).

## confirmPayment(client, sessionId, { amount, reference })
```ts
const session = await confirmPayment(fp, event.data.object.id, { amount: order.totalCents, reference: order.id });
```
Re-fetches the session with your secret key and checks paid + amount + reference. Throws `payment_not_paid`,
`payment_amount_mismatch`, `payment_reference_mismatch`, `payment_session_mismatch`, and `payment_expected_invalid` when your
amount or reference is missing. Call it from webhook, poller and thank-you page alike; make
your own fulfilment idempotent (it is safe to call repeatedly).
