# ai

Talk to a model through OpenRouter, give it tools, let it loop, keep the books. No SDK, no zod: tools are a plain JSON
Schema object plus a small built-in validator. Model default: `anthropic/claude-sonnet-5.5` (checked against
https://openrouter.ai/api/v1/models on 2026-12-16: USD 2 / 10 per million prompt / completion tokens).

Import: `import { createOpenRouter, defineTool, runAgent, guardMoneyAction } from "@franzai/shopkit/ai";`

## createOpenRouter(options) -> client
`{ apiKey, model = DEFAULT_MODEL, fetch = globalThis.fetch, baseUrl, pricing, onCall }`. `client.complete({ messages,
tools, maxTokens, temperature })` returns `{ text, toolCalls, usage, record }`. Messages are
`{role:"system"|"user"|"assistant"|"tool", content}` (assistant may carry `toolCalls`, tool needs `toolCallId`).
```ts
const client = createOpenRouter({ apiKey: env.OPENROUTER_API_KEY, onCall: (r) => save(r) });
const { text, record } = await client.complete({ messages: [{ role: "user", content: "Hi" }], maxTokens: 100 });
```
`record` is the accounting row of that one call: `{ model, usage, costUsd, costSource: "provider"|"estimated"|"unknown",
ms, ok, error? }`. The provider-reported cost wins; otherwise the price list estimates it; unknown models report
`costUsd: undefined` (never a silent 0). Failures throw a `KitError` (`ai_http_error`, `ai_provider_error`,
`ai_bad_answer`) and still call `onCall` with `ok: false`.

## defineTool({ name, description, parameters, run }) -> Tool
`parameters` is JSON Schema with `type: "object"`. Supported subset: object (`properties`, `required`,
`additionalProperties: false`), string (`minLength`, `maxLength`), number, integer, boolean (`minimum`, `maximum`),
array (`items`, `minItems`, `maxItems`), `enum`. Anything else throws `schema_unsupported` at definition time.
Arguments are validated before `run`; problems are listed with paths (`arguments.qty: must be at least 1`).
```ts
const lookup = defineTool<{ sku: string }>({
  name: "lookup_stock", description: "Stock level of a product.",
  parameters: { type: "object", required: ["sku"], properties: { sku: { type: "string" } } },
  run: async ({ sku }) => ({ sku, inStock: 4 }),
});
```

## runAgent({ client, system, messages, tools, maxSteps, maxTokens?, temperature? }) -> AgentResult
The loop: ask, run requested tools, feed results back, repeat until the model answers without tool calls or
`maxSteps` model turns are used. Unknown tools, broken JSON, invalid arguments and thrown errors become
`{"error": "..."}` tool results the model can read and correct. Result: `{ text, messages, steps, records, usage,
costUsd, unknownCostCalls, finished }`; `finished: false` means it hit `maxSteps`. Each step:
`{ turn, call, ok, needsApproval, output }`.
```ts
const r = await runAgent({ client, system: "You help customers.", messages: [{ role: "user", content: "Is A1 in stock?" }],
  tools: [lookup], maxSteps: 5, maxTokens: 300 });
console.log(r.text, r.costUsd);
```

## guardMoneyAction({ limit, amountOf, isApproved?, movedBefore? }) -> (tool) => Tool
Wraps a tool that moves money (integer cents). `limit` is the SUM the AI may move alone through this guard, over all calls
and all tools it wraps: many small amounts reach it too. Make one guard per conversation and pass `movedBefore` (cents
already moved without a person, from your database) so that a new chat does not start at zero. Above the limit, or when the
call names no amount, the tool does NOT run and returns `{ status: "needs_approval", amount, limit, message }`; the loop marks that step `needsApproval: true` so your code
can hand it to a person. `checkMoneyAction(policy, args, moved?)` gives the same decision without a tool.
The guard knows amounts, not owners: check in `run` that the order belongs to the customer who is logged in (recipe 7).
```ts
const guard = guardMoneyAction({ limit: 5000, movedBefore: 1200, amountOf: (a) => (a as { cents?: number }).cents });
const refund = guard(refundTool);
```

## Also exported
`validateAgainstSchema(schema, value)` (list of problems, empty = valid), `assertSupportedSchema(schema)`,
`DEFAULT_MODEL`, `DEFAULT_BASE_URL`, `DEFAULT_PRICING`, `NEEDS_APPROVAL`, and the types `ChatMessage`, `Tool`,
`ToolSpec`, `ToolCall`, `CallRecord`, `Usage`, `Pricing`, `AgentResult`, `AgentStep`, `OpenRouterClient`.
