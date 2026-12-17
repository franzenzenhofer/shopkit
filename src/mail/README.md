# mail

Everything to build, validate, plan and send transactional mail, without any template look or shop flow. Pure
functions; clock, fetch and ids are parameters. Import: `@franzai/shopkit/mail`.

## Addresses
- `isValidEmail(address)` - one plain address, no display name, list or line break. `isValidEmail("a@b.org")`.
- `domainOf("Anna@Example.COM")` is `"example.com"`; `localPartOf(address)` is the lower-case part before "@".
- `parseDomainList("example.org, @shop.example")` - `["example.org", "shop.example"]`.
- `isInternal(address, domains)` - exact domain match (subdomains do not count).

## Templates
- `renderTemplate("Hi {{name}}", { name: "Anna" }, { html?: true })` - `{{var}}` replacement; `html: true` escapes the
  values. A missing variable throws `mail_template_missing_var`. `escapeHtml(text)` is exported too.

## Raw message
- `buildRawMessage({ from: { address, name? }, to, subject, text, html, headers?, messageId, date, boundary })` -
  RFC 822 multipart/alternative, UTF-8 base64 parts, RFC 2047 subject and name, CRLF. Header-injection safe
  (`mail_header_invalid` for line breaks, bad addresses, reserved or non-ASCII extra headers;
  Cc, Bcc, Sender and Return-Path are reserved).
- Helpers: `encodeHeaderText`, `formatMailbox`, `foldHeader`, `base64Body`, `isAscii`, `formatRfc5322Date`.

## Daily caps in a time zone (DST safe)
- `dayKey(nowMs, "Europe/Vienna")` - `"2026-12-16"`.
- `dayStart(nowMs, tz)` / `nextDayStart(nowMs, tz)` - local midnight instants (23 h on 29.03.2026, 25 h on 25.10.2026).
- `countToday(timestampsMs, nowMs, tz)` and `remainingToday(sentToday, limit)`.

## Retry planning
- `DEFAULT_BACKOFF_SEC` = 1 min, 5 min, 30 min, 2 h, 6 h. `nextAttemptAt(nowMs, failedAttempts, schedule?)` gives the
  next instant or `undefined` when used up.
- `isQuotaError(text)` - Cloudflare `E_DAILY_LIMIT_EXCEEDED`.
- `planRetry({ now, failedAttempts, error, permanent?, schedule?, timeZone? })` returns
  `{ action: "retry", at }`, `{ action: "defer", at }` (quota: next local midnight) or `{ action: "fail" }`.
  Your queue stores `at` and the attempt count; the kit holds no state.

## Transports
`Transport = { send(message: MailMessage): Promise<{ messageId }> }` with `MailMessage = { from, to, subject, text,
html, headers? }`. Errors are KitErrors: `mail_quota_exceeded`, `mail_unknown_mailbox` and
`mail_foreign_domain` (both permanent), `mail_header_invalid`, `mail_send_failed`.
- `cloudflareTransport(env.EMAIL)` - Cloudflare Email Service binding, `send({ from: { email, name }, to, subject, text, html, headers })`.
- `httpMailboxTransport({ baseUrl, serviceToken, domains?, fetch?, now?, uuid? })` - appends the raw message to
  `/v1/mailboxes/<localpart>/folders/INBOX/messages` (internal mailboxes, no quota). The API sees only the part before
  the @, so mail to a domain not in `domains` (default: the sender's domain) is refused.

```ts
const transport = isInternal(to, internalDomains) ? mailbox : cloudflareTransport(env.EMAIL);
try {
  await transport.send({ from: { address: "shop@example.org" }, to, subject, text, html,
    headers: listUnsubscribeHeaders({ url: "https://shop.example/u/abc" }) });
} catch (error) {
  const plan = planRetry({ now: Date.now(), failedAttempts: attempts, error: String(error),
    permanent: isKitError(error) && ["mail_unknown_mailbox", "mail_foreign_domain"].includes(error.code) });
}
```

## Unsubscribe
- `listUnsubscribeHeaders({ url, mailto? })` - `List-Unsubscribe` + `List-Unsubscribe-Post: List-Unsubscribe=One-Click`
  (RFC 2369, RFC 8058). The URL must be https and accept POST.
