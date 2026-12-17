import { createOpenRouter, defineTool, guardMoneyAction, runAgent } from "../../src/ai/index.ts";
import { fail } from "../../src/errors/index.ts";

interface RefundArgs {
  readonly orderId: string;
  readonly amount: number;
}

export interface SupportChat {
  readonly question: string;
  /** Orders of the customer who is LOGGED IN, from your session, never from the chat. */
  readonly ownOrderIds: readonly string[];
  /** Cents the AI already refunded to this customer without a person, from your database. */
  readonly refundedByAi: number;
  readonly refund: (orderId: string, amount: number) => Promise<unknown>;
}

export const answerSupport = async (chat: SupportChat): Promise<string> => {
  // one guard per conversation: it adds up all refunds, so many small ones reach the limit too
  const guard = guardMoneyAction({ limit: 2500, movedBefore: chat.refundedByAi, amountOf: (args) => (args as RefundArgs).amount });
  const refundTool = guard(
    defineTool<RefundArgs>({
      name: "refund_order",
      description: "Refund part of an order",
      parameters: {
        type: "object", required: ["orderId", "amount"], additionalProperties: false,
        properties: { orderId: { type: "string" }, amount: { type: "integer", minimum: 1 } },
      },
      run: (args) => chat.ownOrderIds.includes(args.orderId) ? chat.refund(args.orderId, args.amount)
        : fail({ code: "not_your_order", message: "This order does not belong to the customer.", fix: "Ask for one of their own orders." }),
    }),
  );
  const result = await runAgent({
    client: createOpenRouter({ apiKey: env.OPENROUTER_API_KEY }),
    system: "You are the shop's support agent.",
    messages: [{ role: "user", content: chat.question }],
    tools: [refundTool],
    maxSteps: 5,
  });
  // result.steps[n].needsApproval is true when the limit was reached: route it to a person
  return result.text;
};
