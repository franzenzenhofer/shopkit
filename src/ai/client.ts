import { fail } from "../errors/index.ts";
import type { CallRecord, ChatMessage, CompleteRequest, CompleteResult, OpenRouterClient, Pricing, ToolCall, ToolSpec,
  Tool, Usage } from "./types.ts";

export const DEFAULT_MODEL = "anthropic/claude-sonnet-5.5";
export const DEFAULT_BASE_URL = "https://openrouter.ai/api/v1";
/** Price list of the default model, verified against https://openrouter.ai/api/v1/models on 2026-12-16. */
export const DEFAULT_PRICING: Readonly<Record<string, Pricing>> = {
  "anthropic/claude-sonnet-5.5": { promptPerMillion: 2, completionPerMillion: 10 },
};

const ERROR_BODY_LIMIT = 500;
const MILLION = 1_000_000;

export interface OpenRouterOptions {
  readonly apiKey: string;
  readonly model?: string;
  readonly fetch?: typeof fetch;
  readonly baseUrl?: string;
  /** Prices used when the provider does not report a cost. Defaults to DEFAULT_PRICING for known models. */
  readonly pricing?: Pricing;
  /** Called after every call (success or failure) with its accounting record, e.g. to store it. */
  readonly onCall?: (record: CallRecord) => void | Promise<void>;
}

interface WireToolCall { readonly id?: string; readonly function?: { readonly name?: string; readonly arguments?: string } }
interface WireResponse {
  readonly error?: { readonly message?: string };
  readonly choices?: readonly { readonly message?: { readonly content?: string | null;
    readonly tool_calls?: readonly WireToolCall[] } }[];
  readonly usage?: { readonly prompt_tokens?: number; readonly completion_tokens?: number; readonly cost?: number };
}

const toWireMessage = (message: ChatMessage): Record<string, unknown> => {
  if (message.role === "tool") return { role: "tool", tool_call_id: message.toolCallId, content: message.content };
  if (message.role !== "assistant") return { role: message.role, content: message.content };
  const calls = message.toolCalls ?? [];
  return {
    role: "assistant",
    content: message.content === "" && calls.length > 0 ? null : message.content,
    ...(calls.length === 0 ? {} : { tool_calls: calls.map((call) => ({ id: call.id, type: "function",
      function: { name: call.name, arguments: call.arguments } })) }),
  };
};

const toSpec = (tool: ToolSpec | Tool): ToolSpec => ("spec" in tool ? tool.spec : tool);

const buildBody = (model: string, request: CompleteRequest): Record<string, unknown> => ({
  model,
  messages: request.messages.map(toWireMessage),
  usage: { include: true },
  ...(request.tools === undefined || request.tools.length === 0 ? {} : { tools: request.tools.map((t) => {
    const spec = toSpec(t);
    return { type: "function", function: { name: spec.name, description: spec.description, parameters: spec.parameters } };
  }) }),
  ...(request.maxTokens === undefined ? {} : { max_tokens: request.maxTokens }),
  ...(request.temperature === undefined ? {} : { temperature: request.temperature }),
});

const parseToolCalls = (calls: readonly WireToolCall[] | undefined): readonly ToolCall[] =>
  (calls ?? []).map((call, index) => ({
    id: call.id ?? `call_${index}`, name: call.function?.name ?? "", arguments: call.function?.arguments ?? "" }));

const estimate = (usage: Usage, pricing: Pricing | undefined): number | undefined =>
  pricing === undefined ? undefined
    : (usage.promptTokens * pricing.promptPerMillion + usage.completionTokens * pricing.completionPerMillion) / MILLION;

const costOf = (reported: number | undefined, usage: Usage, pricing: Pricing | undefined):
  Pick<CallRecord, "costUsd" | "costSource"> => {
  if (reported !== undefined) return { costUsd: reported, costSource: "provider" };
  const estimated = estimate(usage, pricing);
  return estimated === undefined ? { costUsd: undefined, costSource: "unknown" } : { costUsd: estimated, costSource: "estimated" };
};

const parseBody = (text: string, status: number): WireResponse => {
  try {
    return JSON.parse(text) as WireResponse;
  } catch {
    return fail({ code: "ai_bad_answer", status: 502, message: `OpenRouter answer is not JSON: ${text.slice(0, ERROR_BODY_LIMIT)}`,
      fix: `Check baseUrl and the provider status (HTTP ${status}).` });
  }
};

const send = async (options: OpenRouterOptions, model: string, request: CompleteRequest): Promise<WireResponse> => {
  const doFetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const response = await doFetch(`${options.baseUrl ?? DEFAULT_BASE_URL}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${options.apiKey}` },
    body: JSON.stringify(buildBody(model, request)),
  });
  const text = await response.text();
  if (!response.ok) {
    return fail({ code: "ai_http_error", status: response.status, message: `OpenRouter HTTP ${response.status}: ${text.slice(0, ERROR_BODY_LIMIT)}`,
      fix: "Check the API key, the model id and your OpenRouter credit." });
  }
  const body = parseBody(text, response.status);
  if (body.error !== undefined) {
    return fail({ code: "ai_provider_error", status: 502, message: `Provider error: ${body.error.message ?? "unknown"}`,
      fix: "Retry later or pick another model." });
  }
  return body;
};

/** Creates the model client. Every call yields a `record` (tokens, cost, time) and is also passed to `onCall`. */
export const createOpenRouter = (options: OpenRouterOptions): OpenRouterClient => {
  if (options.apiKey === "") {
    fail({ code: "ai_no_key", message: "createOpenRouter needs a non-empty apiKey.", fix: "Pass your OpenRouter key from an env variable." });
  }
  const model = options.model ?? DEFAULT_MODEL;
  const pricing = options.pricing ?? DEFAULT_PRICING[model];
  const complete = async (request: CompleteRequest): Promise<CompleteResult> => {
    const started = Date.now();
    const failed = async (error: unknown): Promise<never> => {
      await options.onCall?.({ model, usage: { promptTokens: 0, completionTokens: 0 }, costUsd: undefined,
        costSource: "unknown", ms: Date.now() - started, ok: false, error: error instanceof Error ? error.message : String(error) });
      throw error;
    };
    let body: WireResponse;
    try {
      body = await send(options, model, request);
    } catch (error) {
      return failed(error);
    }
    const message = body.choices?.[0]?.message;
    if (message === undefined) return failed(new Error("Provider answer has no choices[0].message."));
    const usage = { promptTokens: body.usage?.prompt_tokens ?? 0, completionTokens: body.usage?.completion_tokens ?? 0 };
    const record: CallRecord = { model, usage, ...costOf(body.usage?.cost, usage, pricing), ms: Date.now() - started, ok: true };
    await options.onCall?.(record);
    return { text: message.content ?? "", toolCalls: parseToolCalls(message.tool_calls), usage, record };
  };
  return { model, complete };
};
