# Security

## Reporting a vulnerability
Report it privately through GitHub security advisories: https://github.com/franzenzenhofer/shopkit/security/advisories/new
Please do not open a public issue for a vulnerability. Include the affected module, the version and steps to reproduce.

## Scope
The kit handles play money only. FranzPay (https://franzpay.franzai.com) is a play-money provider and moves no real
funds. Do not use shopkit's payment modules to process real payments.

## Keys
Never commit keys. Keep `.env` and `.env.test` in `.gitignore`. `shopkit franzpay-setup` warns when the env file is
inside a git repository and not ignored. If a key leaks, rotate it.
