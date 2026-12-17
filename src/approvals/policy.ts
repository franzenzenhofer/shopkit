/** Limits for one kind of action. An action above a limit needs a human decision. */
export interface KindLimits {
  readonly maxAmount?: number;
  readonly maxRecipients?: number;
}

/** The approval policy as plain data. Amounts are integer minor units (cents). */
export interface ApprovalPolicy extends KindLimits {
  /** Kinds that always need approval, whatever amount or recipient count. */
  readonly alwaysKinds: readonly string[];
  /** Per-kind limits that replace the global ones for that kind. */
  readonly perKind?: Readonly<Record<string, KindLimits>>;
}

/** The action to judge. */
export interface ApprovalAction {
  readonly kind: string;
  readonly amount?: number;
  readonly recipients?: number;
}

interface Judged {
  readonly limits: KindLimits;
  /** Limits made for this kind: every limited number must be given. */
  readonly strict: boolean;
}

const limitsFor = (policy: ApprovalPolicy, kind: string): Judged => {
  const own = policy.perKind !== undefined && Object.hasOwn(policy.perKind, kind) ? policy.perKind[kind] : undefined;
  return own === undefined ? { limits: policy, strict: false } : { limits: own, strict: true };
};

const isCount = (value: number | undefined): value is number => value !== undefined && Number.isSafeInteger(value) && value >= 0;

/** Why the action needs approval, or undefined when it may run alone. A broken number, or none at all, needs approval. */
export const approvalReason = (policy: ApprovalPolicy, action: ApprovalAction): string | undefined => {
  if (policy.alwaysKinds.includes(action.kind)) return `kind '${action.kind}' always needs approval`;
  const { limits, strict } = limitsFor(policy, action.kind);
  const checks = [
    { name: "amount", given: "amount" in action, value: action.amount, max: limits.maxAmount, over: `amount ${action.amount} is above the limit ${limits.maxAmount}` },
    { name: "recipients", given: "recipients" in action, value: action.recipients, max: limits.maxRecipients,
      over: `${action.recipients} recipients are above the limit ${limits.maxRecipients}` },
  ].filter((check) => check.max !== undefined);
  for (const { name, given, value, max, over } of checks) {
    if ((given || strict) && !isCount(value)) return `${name} is ${String(value)}, not a whole number of 0 or more`;
    if (isCount(value) && !(value <= (max as number))) return over;
  }
  return checks.length > 0 && checks.every((check) => !check.given)
    ? "the action gives no amount or recipient count to check" : undefined;
};

/** True when the action must be approved by a human before it runs. */
export const needsApproval = (policy: ApprovalPolicy, action: ApprovalAction): boolean =>
  approvalReason(policy, action) !== undefined;
