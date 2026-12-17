# http

Helpers on the standard Web `Request` / `Response`, so the same handler runs in Cloudflare Workers, Deno, Node 20+ and
service workers. No router, no framework. All failures are `KitError`s; `errorResponse` turns them into answers.

Import: `import { readJson, json, errorResponse, cors, preflight, pageParams, idempotencyKeyOf, franzpayWebhookHandler } from "@franzai/shopkit/http";`

## readJson(request, schema, { maxBytes? }) -> Promise<T>
Checks `Content-Type` (`application/json` or `+json`), reads at most `maxBytes` (default 1,000,000, enforced while
streaming), parses and validates with the `ai` module's JSON Schema subset. Errors: 415 `http_unsupported_media_type`,
413 `http_body_too_large`, 400 `http_invalid_json`, 400 `http_invalid_body` (`details.issues`, paths start at `body`),
500 `http_schema_unsupported` (your schema uses a keyword the validator ignores).
```ts
const order = await readJson<{ email: string }>(request, { type: "object", required: ["email"], properties: { email: { type: "string" } } });
```

## json(data, init?) -> Response
`JSON.stringify` plus `content-type: application/json; charset=utf-8`; `init` is a normal `ResponseInit`.
```ts
return json({ id }, { status: 201 });
```

## errorResponse(error, { report? }) -> Response
A `KitError` about the visitor's request -> its `status` and `{ error: { code, message, fix, details } }`. Everything else
(other exceptions, status 500 and above, errors marked `internal` such as answers of the payment service) -> a generic 5xx
answer: visitors never see internal text. `report(error)` gets every hidden error, so write it to your log there.
```ts
try { return await handle(request); } catch (error) { return errorResponse(error, { report: log }); }
```

## cors(response, { origins, request?, ... }) and preflight(request, options) -> Response | undefined
`origins` is a list of exact origins or `"*"`. `cors` returns a copy of the response with `Access-Control-Allow-Origin`
when the `request`'s `Origin` is allowed. With a list it always adds `Origin` to `Vary` and keeps what `Vary` already has. `preflight` answers an
OPTIONS preflight with 204 (`methods`, `headers`, `maxAgeSeconds` optional) and returns `undefined` for every other request.
```ts
const options = { origins: ["https://shop.example.com"] };
const early = preflight(request, options);
if (early) return early;
return cors(json(data), { ...options, request });
```

## pageParams(url, { maxLimit?, defaultLimit? }) -> { limit, cursor? }
Reads `?limit=&cursor=`. No limit = `defaultLimit` (20), too large = clamped to `maxLimit` (100), junk = 400
`http_bad_page_params`. Feeds straight into `store.list`.
```ts
const { limit, cursor } = pageParams(request.url, { maxLimit: 50 });
```

## idempotencyKeyOf(request, { required? }) -> string | undefined
The `Idempotency-Key` header (1-255 printable ASCII characters, no spaces), `undefined` when absent; `required: true`
makes absence a 400. Invalid keys are 400 `http_idempotency_key_invalid`.

## franzpayWebhookHandler({ secret, onEvent, now?, toleranceSeconds?, maxBytes? }) -> (request) => Promise<Response>
POST handler for a FranzPay webhook endpoint. Reads the raw body, verifies `FranzPay-Signature` and age with
`franzpay.verifyWebhook`, awaits `onEvent(event)` and answers `200 { received: true }`. Bad signature / body = 400, other methods = 405, a `KitError` thrown in
`onEvent` = its own status, any other exception = 500. FranzPay retries every answer that is not 2xx, up to 3 times. Make `onEvent` idempotent: the same event can arrive twice.
```ts
export default { fetch: franzpayWebhookHandler({ secret: env.WHSEC, onEvent: async (event) => { await markPaid(event); } }) };
```
