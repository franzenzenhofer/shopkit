# auth

Stateless building blocks for login: signed tokens, magic links, cookies, rate limits, CSRF. Pure functions; time is
passed in as unix seconds (`now`), storage is yours. Import: `@franzai/shopkit/auth`.

## Signed tokens
- `signValue(secret, payload, expires, purpose?): Promise<string>` - `base64url(payload).expires.hmac`, safe in cookie or URL.
  Always give a `purpose`: a token made for one job is then refused everywhere else.
  `const t = await signValue(secret, "user:42", now + 3600, "session");`
- `verifyValue(secret, value, now, purpose?): Promise<VerifyResult>` - `{ ok: true, payload, expires }` or
  `{ ok: false, reason: "malformed" | "bad_signature" | "expired" }`.

## Magic links
- `createMagicLinkToken({ secret, subject, expires, id? }): Promise<string>` - signed token with a random id.
- `verifyMagicLinkToken(secret, token, now)` - `{ ok: true, subject, id, expires }` or `{ ok: false, reason }`.
- `magicLinkUrl(origin, path, token)` - `https://shop.example/login/verify?token=...`.

ONE-TIME USE IS YOUR STORAGE'S JOB. The kit is stateless: after a successful verify, insert `id` into a table (keep
it until `expires`) and refuse a token whose `id` is already there. Without that a link works until it expires.

## Cookies (pure strings)
- `serializeCookie(name, value, { maxAgeSec, path?, domain?, sameSite?, secure?, httpOnly? })` - `Set-Cookie` value;
  defaults `Path=/; SameSite=Lax; HttpOnly; Secure`. Throws `cookie_invalid` for values that could inject attributes.
- `clearCookie(name, path?, domain?)` - expires the cookie; pass the same path and domain it was set with.
- `parseCookies(header)` / `readCookie(header, name)` - from the request `Cookie` header.

## Rate limit (fixed window, state in, state out)
- `decideRateLimit(state | undefined, now, { limit, windowSec }): { allowed, state, retryAfterSec }`
  ```ts
  // `limits` is a sqlStore<RateState>: update() lets only one request at a time change the counter. Plain get + put
  // would let many parallel requests read the same count and all pass.
  let d: RateDecision | undefined;
  await update(limits, key, (state) => (d = decideRateLimit(state, now, { limit: 5, windowSec: 60 })).state);
  if (d?.allowed !== true) return new Response("slow down", { status: 429, headers: { "Retry-After": String(d?.retryAfterSec ?? 60) } });
  ```
- `encodeRateState(state)` / `decodeRateState(text)` - string form for storage.

## CSRF
- `deriveCsrfToken(secret, sessionId)` - token for a hidden form field or header.
- `verifyCsrfToken(secret, sessionId, token): Promise<boolean>` - constant time.
