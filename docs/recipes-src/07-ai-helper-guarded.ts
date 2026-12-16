import { createOpenRouter, defineTool, guardMoneyAction, runAgent } from "../../src/ai/index.ts";

interface RefundArgs {
  readonly orderId: string;
  readonly amount: number;
}

export const answerSupport = async (
  question: string, refund: (orderId: string, amount: number) => Promise<unknown>,
): Promise<string> => {
  const refundTool = guardMoneyAction({ limit: 2500, amountOf: (args) => (args as RefundArgs).amount })(
    defineTool<RefundArgs>({
      name: "refund_order",
      description: "Refund part of an order",
      parameters: {
        type: "object", required: ["orderId", "amount"],
        properties: { orderId: { type: "string" }, amount: { type: "integer", minimum: 1 } },
      },
      run: (args) => refund(args.orderId, args.amount),
    }),
  );
  const result = await runAgent({
    client: createOpenRouter({ apiKey: env.OPENROUTER_API_KEY }),
    system: "You are the shop's support agent.",
    messages: [{ role: "user", content: question }],
    tools: [refundTool],
    maxSteps: 5,
  });
  // result.steps[n].needsApproval is true when the amount was above the limit: route it to a person
  return result.text;
};
