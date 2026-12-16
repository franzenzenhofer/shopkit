import { NEEDS_APPROVAL } from "./guard.ts";
import type { AgentResult, AgentStep, CallRecord, ChatMessage, OpenRouterClient, Tool, ToolCall, Usage } from "./types.ts";

export interface AgentOptions {
  readonly client: OpenRouterClient;
  readonly system: string;
  readonly messages: readonly ChatMessage[];
  readonly tools: readonly Tool[];
  readonly maxSteps: number;
  readonly maxTokens?: number;
  readonly temperature?: number;
}

type Outcome = { readonly ok: boolean; readonly needsApproval: boolean; readonly output: string };

const failure = (message: string): Outcome => ({ ok: false, needsApproval: false, output: JSON.stringify({ error: message }) });

const parseArguments = (raw: string): { readonly value: unknown } | { readonly error: string } => {
  if (raw.trim() === "") return { value: {} };
  try {
    return { value: JSON.parse(raw) as unknown };
  } catch (error) {
    return { error: `Arguments are not valid JSON (${error instanceof Error ? error.message : "parse error"}). Send one JSON object.` };
  }
};

const isApprovalRequest = (result: unknown): boolean =>
  typeof result === "object" && result !== null && (result as { status?: unknown }).status === NEEDS_APPROVAL;

/** Runs one requested call. Unknown tool, bad JSON, invalid arguments and thrown errors all become a readable error result. */
const runCall = async (tools: readonly Tool[], call: ToolCall): Promise<Outcome> => {
  const tool = tools.find((candidate) => candidate.spec.name === call.name);
  if (tool === undefined) {
    return failure(`Unknown tool '${call.name}'. Available tools: ${tools.map((t) => t.spec.name).join(", ") || "none"}.`);
  }
  const args = parseArguments(call.arguments);
  if ("error" in args) return failure(args.error);
  try {
    const result = await tool.run(args.value);
    return { ok: true, needsApproval: isApprovalRequest(result),
      output: typeof result === "string" ? result : JSON.stringify(result ?? null) };
  } catch (error) {
    return failure(error instanceof Error ? error.message : String(error));
  }
};

const addUsage = (a: Usage, b: Usage): Usage =>
  ({ promptTokens: a.promptTokens + b.promptTokens, completionTokens: a.completionTokens + b.completionTokens });

const summarise = (records: readonly CallRecord[]): Pick<AgentResult, "usage" | "costUsd" | "unknownCostCalls"> => ({
  usage: records.reduce((sum, r) => addUsage(sum, r.usage), { promptTokens: 0, completionTokens: 0 }),
  costUsd: records.reduce((sum, r) => sum + (r.costUsd ?? 0), 0),
  unknownCostCalls: records.filter((r) => r.costUsd === undefined).length,
});

/**
 * The tool loop: ask the model, run the tools it requests, feed each result (or error) back as a `tool` message,
 * repeat until the model answers without tool calls or `maxSteps` model turns are used up.
 */
export const runAgent = async (options: AgentOptions): Promise<AgentResult> => {
  let messages: readonly ChatMessage[] = [...options.messages];
  let steps: readonly AgentStep[] = [];
  let records: readonly CallRecord[] = [];
  let text = "";
  let finished = false;
  for (let turn = 1; turn <= options.maxSteps && !finished; turn += 1) {
    const answer = await options.client.complete({
      messages: [{ role: "system", content: options.system }, ...messages], tools: options.tools,
      ...(options.maxTokens === undefined ? {} : { maxTokens: options.maxTokens }),
      ...(options.temperature === undefined ? {} : { temperature: options.temperature }) });
    records = [...records, answer.record];
    text = answer.text;
    messages = [...messages, { role: "assistant", content: answer.text, toolCalls: answer.toolCalls }];
    finished = answer.toolCalls.length === 0;
    for (const call of answer.toolCalls) {
      const outcome = await runCall(options.tools, call);
      steps = [...steps, { turn, call, ...outcome }];
      messages = [...messages, { role: "tool", toolCallId: call.id, content: outcome.output }];
    }
  }
  return { text, messages, steps, records, finished, ...summarise(records) };
};
