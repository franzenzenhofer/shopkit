import { fail } from "../errors/index.ts";
import { isCents } from "../money/index.ts";
import type { Tool } from "./types.ts";

export const NEEDS_APPROVAL = "needs_approval";

export interface MoneyPolicy {
  /** The most (integer cents) the AI may move alone IN TOTAL through one guard. Above it a person decides. */
  readonly limit: number;
  /** Reads the amount in cents out of the arguments. undefined = no amount given, which always needs approval. */
  readonly amountOf: (args: unknown) => number | undefined;
  /** Optional: true when a human already approved exactly these arguments (e.g. an approval id in the args). */
  readonly isApproved?: (args: unknown) => boolean;
  /** Cents already moved without a person before this guard was made, from your database. Default 0. */
  readonly movedBefore?: number;
}

export interface ApprovalRequest {
  readonly status: typeof NEEDS_APPROVAL;
  /** null when the call named no amount. */
  readonly amount: number | null;
  readonly limit: number;
  readonly message: string;
}

const request = (policy: MoneyPolicy, amount: number | null, reason: string): ApprovalRequest => ({
  status: NEEDS_APPROVAL, amount, limit: policy.limit, message: `${reason} A human must approve it; tell the customer that.`,
});

/**
 * The decision for one set of arguments: undefined = go ahead, otherwise the approval request. `moved` is what was
 * moved already: many small amounts are judged by their sum.
 */
export const checkMoneyAction = (policy: MoneyPolicy, args: unknown, moved: number = policy.movedBefore ?? 0): ApprovalRequest | undefined => {
  const amount = policy.amountOf(args);
  if ((amount !== undefined && !isCents(amount)) || !isCents(moved)) {
    return fail({ code: "money_bad_amount", message: `Amount ${amount} or the sum so far ${moved} is not a whole number of cents >= 0.`,
      fix: "Make amountOf and movedBefore integer cents." });
  }
  if (policy.isApproved?.(args) === true) return undefined;
  if (amount === undefined) return request(policy, null, "The call names no amount.");
  if (moved + amount <= policy.limit) return undefined;
  return request(policy, amount, `Amount ${amount} (after ${moved} already moved) is above the automatic limit of ${policy.limit}.`);
};

/**
 * Wraps a tool: above the limit the tool does NOT run. It returns an approval request as its result, which the model
 * reads and `runAgent` flags as `needsApproval` on the step, so your code can route it to a person. The guard adds up
 * what it let through, over all tools it wraps: make ONE guard per conversation and pass `movedBefore` for the rest.
 */
export const guardMoneyAction = (policy: MoneyPolicy): ((tool: Tool) => Tool) => {
  let moved = policy.movedBefore ?? 0;
  return (tool) => ({
    spec: tool.spec,
    run: async (args) => {
      const needsHuman = checkMoneyAction(policy, args, moved);
      if (needsHuman !== undefined) return needsHuman;
      // counted before the tool runs: parallel calls and failed attempts use up the limit too
      moved += policy.amountOf(args) ?? 0;
      return tool.run(args);
    },
  });
};
