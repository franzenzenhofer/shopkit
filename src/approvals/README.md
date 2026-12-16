# approvals

Human-in-the-loop for risky actions (big refunds, mass mailings, deletions): a policy says which actions need a
human, a small state machine tracks the request. Pure functions; you store the `ApprovalState`. Times are unix seconds.

```ts
import { needsApproval, requestApproval, approvalTransition } from "@franzai/shopkit/approvals";
```

## Policy
- `ApprovalPolicy` - `{ maxAmount?, maxRecipients?, alwaysKinds, perKind? }`; amounts in cents. `perKind` limits
  replace the global ones for that kind.
- `needsApproval(policy, { kind, amount?, recipients? })` - true when the action is above a limit or in `alwaysKinds`.
- `approvalReason(policy, action)` - the reason text, `undefined` when the action may run alone.

```ts
const policy = { maxAmount: 10_000, maxRecipients: 50, alwaysKinds: ["delete_customer"] };
needsApproval(policy, { kind: "refund", amount: 25_000 }); // true
```

## State machine
Statuses: `pending`, `approved`, `rejected`, `executed`, `expired`.
- `requestApproval(now, ttlSeconds)` - new pending request.
- `approvalTransition(state, "approve" | "reject" | "execute" | "expire", now)` - new state; illegal moves throw a
  `KitError` (`approvals.illegal_transition`). Decisions are final; an expired request cannot be approved or executed;
  `execute` works once.
- `currentStatus(state, now)` - the status including time-based expiry.
- `allowedEvents(state, now)` - the events possible now.
