import { fail } from "../errors/index.ts";
import type { Tool } from "./types.ts";

export const NEEDS_APPROVAL = "needs_approval";

export interface MoneyPolicy {
  /** Largest amount (integer cents) the AI may move alone. Above it the call becomes "needs approval". */
  readonly limit: number;
  /** Reads the amount in cents out of the validated arguments; undefined means "no amount given". */
  readonly amountOf: (args: unknown) => number | undefined;
  /** Optional: true when a human already approved exactly these arguments (e.g. an approval id in the args). */
  readonly isApproved?: (args: unknown) => boolean;
}

export interface ApprovalRequest {
  readonly status: typeof NEEDS_APPROVAL;
  readonly amount: number;
  readonly limit: number;
  readonly message: string;
}

/** The decision for one set of arguments: undefined = go ahead, otherwise the approval request. */
export const checkMoneyAction = (policy: MoneyPolicy, args: unknown): ApprovalRequest | undefined => {
  const amount = policy.amountOf(args);
  if (amount === undefined) return undefined;
  if (!Number.isInteger(amount) || amount < 0) {
    return fail({ code: "money_bad_amount", message: `Amount ${amount} is not a whole number of cents >= 0.`,
      fix: "Make amountOf return integer cents." });
  }
  if (amount <= policy.limit || policy.isApproved?.(args) === true) return undefined;
  return { status: NEEDS_APPROVAL, amount, limit: policy.limit,
    message: `Amount ${amount} is above the automatic limit of ${policy.limit}. A human must approve it; tell the customer that.` };
};

/**
 * Wraps a tool: above the limit the tool does NOT run. It returns an approval request as its result, which the model
 * reads and `runAgent` flags as `needsApproval` on the step, so your code can route it to a person.
 */
export const guardMoneyAction = (policy: MoneyPolicy): ((tool: Tool) => Tool) => (tool) => ({
  spec: tool.spec,
  run: async (args) => checkMoneyAction(policy, args) ?? tool.run(args),
});
