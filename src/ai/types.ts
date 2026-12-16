/** Provider-neutral chat types (OpenAI tool-call shape on the wire, camelCase in code). */

/** A function the model may call. `parameters` is a JSON Schema object (supported subset: see schema.ts). */
export interface ToolSpec {
  readonly name: string;
  readonly description: string;
  readonly parameters: Readonly<Record<string, unknown>>;
}

/** One tool call requested by the model. `arguments` is the raw JSON text the model produced. */
export interface ToolCall {
  readonly id: string;
  readonly name: string;
  readonly arguments: string;
}

export type ChatMessage =
  | { readonly role: "system"; readonly content: string }
  | { readonly role: "user"; readonly content: string }
  | { readonly role: "assistant"; readonly content: string; readonly toolCalls?: readonly ToolCall[] }
  | { readonly role: "tool"; readonly toolCallId: string; readonly content: string };

export interface Usage {
  readonly promptTokens: number;
  readonly completionTokens: number;
}

/** Price of one million tokens in US dollars. */
export interface Pricing {
  readonly promptPerMillion: number;
  readonly completionPerMillion: number;
}

/** Accounting record of ONE model call. `costUsd` is undefined when neither the provider nor `pricing` knows it. */
export interface CallRecord {
  readonly model: string;
  readonly usage: Usage;
  readonly costUsd: number | undefined;
  readonly costSource: "provider" | "estimated" | "unknown";
  readonly ms: number;
  readonly ok: boolean;
  readonly error?: string;
}

export interface CompleteRequest {
  readonly messages: readonly ChatMessage[];
  readonly tools?: readonly (ToolSpec | Tool)[];
  readonly maxTokens?: number;
  readonly temperature?: number;
}

export interface CompleteResult {
  readonly text: string;
  readonly toolCalls: readonly ToolCall[];
  readonly usage: Usage;
  readonly record: CallRecord;
}

export interface OpenRouterClient {
  readonly model: string;
  readonly complete: (request: CompleteRequest) => Promise<CompleteResult>;
}

/** A tool the agent loop can run. `run` receives the VALIDATED arguments and returns any JSON-able value. */
export interface Tool {
  readonly spec: ToolSpec;
  readonly run: (args: unknown) => Promise<unknown>;
}

/** One tool execution inside the loop. `output` is what the model saw (the result or the error text). */
export interface AgentStep {
  readonly turn: number;
  readonly call: ToolCall;
  readonly ok: boolean;
  readonly needsApproval: boolean;
  readonly output: string;
}

export interface AgentResult {
  readonly text: string;
  readonly messages: readonly ChatMessage[];
  readonly steps: readonly AgentStep[];
  readonly records: readonly CallRecord[];
  readonly usage: Usage;
  /** Sum of the known `costUsd` of all calls (calls with unknown cost add 0, see `unknownCostCalls`). */
  readonly costUsd: number;
  readonly unknownCostCalls: number;
  /** False when the loop stopped at `maxSteps` while the model still wanted to call tools. */
  readonly finished: boolean;
}
