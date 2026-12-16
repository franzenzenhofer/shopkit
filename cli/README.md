# shopkit CLI

Node-only helper (`node >= 20`, no dependencies). After `npm i @franzai/shopkit` run `npx shopkit <command>`.

## shopkit franzpay-setup

```
npx shopkit franzpay-setup --name "My Shop" [--webhook-url https://example.com/franzpay/webhook] [--env .env]
```

Creates a FranzPay test merchant named "(Test) My Shop", a webhook endpoint (only when `--webhook-url` is given) and one
test buyer with a play card, then APPENDS to the env file (default `.env`, mode 600):

`FRANZPAY_SECRET_KEY`, `FRANZPAY_PUBLISHABLE_KEY`, `FRANZPAY_WEBHOOK_SECRET` (with webhook), `FRANZPAY_TEST_CARD_NUMBER`,
`FRANZPAY_TEST_CARD_EXP` (`MM/YYYY`), `FRANZPAY_TEST_CARD_CVC`.

- Secrets are never printed. Output: `written to .env: FRANZPAY_SECRET_KEY, ...`.
- If the file already holds any of these keys it changes nothing, creates nothing and exits 1.
- Warns when the env file is inside a git repository and not gitignored.
- FranzPay allows about 40 signups per hour per IP address. Each run uses two (merchant and buyer). On `signup_limit`
  wait, or run it from another network.

## shopkit doctor

```
npx shopkit doctor [--env .env]
```

One line per check, `OK` or `FAIL ... - fix: ...`; exit code 1 when any check fails. Checks: Node >= 20, the
FranzPay secret key answers, `FRANZPAY_WEBHOOK_SECRET` is set, and `OPENROUTER_API_KEY` works when it is set
(`GET https://openrouter.ai/api/v1/key`). Real environment variables win over the env file.

## Flags

`--env <file>` (not `--env-file`: Node 22+ itself consumes that flag, even after the script name), `--name`,
`--webhook-url`, `--api-base <url>` (default `https://franzpay.franzai.com/v1`).
