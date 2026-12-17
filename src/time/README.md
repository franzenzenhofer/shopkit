# time

The clock checks every other module uses. A missing or broken time throws instead of making an expired login link,
voucher or webhook look valid. Import: `@franzai/shopkit/time`.

- `assertMillis(value, label?, code?)` - returns the value when it is a finite number (milliseconds), else throws `time_invalid`.
  `assertMillis(Date.now())`
- `assertUnixSeconds(value, label?, code?)` - the same for unix SECONDS; also refuses milliseconds passed by mistake.
  `assertUnixSeconds(Math.floor(Date.now() / 1000) + 900, "expires")`
- `DAY_MS`, `DAY_SECONDS`, `MAX_UNIX_SECONDS`.

Which unit? `auth`, `approvals`, `jobs`, `privacy` and `reconcile` use unix seconds. All other modules use milliseconds.
