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

const limitsFor = (policy: ApprovalPolicy, kind: string): KindLimits =>
  policy.perKind?.[kind] ?? { ...(policy.maxAmount === undefined ? {} : { maxAmount: policy.maxAmount }),
    ...(policy.maxRecipients === undefined ? {} : { maxRecipients: policy.maxRecipients }) };

/** Why the action needs approval, or undefined when it may run alone. */
export const approvalReason = (policy: ApprovalPolicy, action: ApprovalAction): string | undefined => {
  if (policy.alwaysKinds.includes(action.kind)) return `kind '${action.kind}' always needs approval`;
  const limits = limitsFor(policy, action.kind);
  if (limits.maxAmount !== undefined && (action.amount ?? 0) > limits.maxAmount) {
    return `amount ${action.amount} is above the limit ${limits.maxAmount}`;
  }
  if (limits.maxRecipients !== undefined && (action.recipients ?? 0) > limits.maxRecipients) {
    return `${action.recipients} recipients are above the limit ${limits.maxRecipients}`;
  }
  return undefined;
};

/** True when the action must be approved by a human before it runs. */
export const needsApproval = (policy: ApprovalPolicy, action: ApprovalAction): boolean =>
  approvalReason(policy, action) !== undefined;
