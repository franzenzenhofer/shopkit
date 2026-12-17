# jobs

Retry schedule, job state machine and idempotency keys for background work (send mail, sync stock, retry a webhook).
Pure functions: you store the `JobState` wherever you like, the kit decides what happens next. Times are unix seconds.

```ts
import { newJob, transition, claimDecision, backoffSchedule } from "@franzai/shopkit/jobs";
```

## Backoff
- `DEFAULT_BACKOFF` - `{ baseSeconds: 60, factor: 5, maxSeconds: 7200, maxAttempts: 5 }`.
- `backoffSeconds(attempt, policy?)` - delay after the n-th failure: `backoffSeconds(2)` is `300`.
- `backoffSchedule(policy?)` - all delays: `[60, 300, 1500, 7200]`.
- `nextAttempt(now, attempt, policy?)` - unix time of the retry, `null` when out of attempts.

## State machine
Statuses: `queued`, `running`, `done`, `failed` (waiting for retry), `dead` (given up).
- `newJob(runAt)` - a queued job.
- `claimDecision(job, now, policy?)` - `{ claimable, reason }`; reasons `due`, `lease_expired`, `not_due`, `leased`, `finished`,
  `attempts_used` (the worker crashed in every attempt: send the event `fail`, the job becomes `dead`).
- `transition(job, event, now, policy?)` - events `claim` (with `leaseSeconds`), `succeed`, `fail`, `requeue` (dead only).
  Illegal moves throw a `KitError` (`jobs.illegal_transition`).

```ts
let job = newJob(now);
if (claimDecision(job, now).claimable) job = transition(job, { type: "claim", leaseSeconds: 60 }, now);
job = transition(job, { type: "fail" }, now); // status "failed", runAt = now + 60
```

## Keys
- `idempotencyKey(...parts)` - `idempotencyKey("order", 7)` is `"order|7"`; separators in parts are escaped.
- `utcDayKey(unix)` - `"2026-12-16"`.
- `dailyKey(unix, ...parts)` - once-per-day key.
- `alreadyDone(seen, key)` - is the key in the set of used keys.
