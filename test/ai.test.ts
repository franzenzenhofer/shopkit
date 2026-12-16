import { describe, expect, it } from "vitest";
import { createOpenRouter, defineTool, guardMoneyAction, runAgent, validateAgainstSchema, assertSupportedSchema,
  checkMoneyAction, DEFAULT_MODEL } from "../src/ai/index.ts";
import type { CallRecord } from "../src/ai/index.ts";
import { isKitError } from "../src/errors/index.ts";

const loadKey = (): string | undefined => process.env["OPENROUTER_API_KEY"] || undefined;
const apiKey = loadKey();
if (apiKey === undefined) console.warn("ai.test: OPENROUTER_API_KEY not set, live OpenRouter tests are skipped.");

const schema = {
  type: "object", required: ["name", "qty"], additionalProperties: false,
  properties: {
    name: { type: "string", minLength: 2 },
    qty: { type: "integer", minimum: 1, maximum: 10 },
    size: { type: "string", enum: ["s", "m", "l"] },
    tags: { type: "array", items: { type: "string" }, maxItems: 2 },
    gift: { type: "boolean" },
    price: { type: "number" },
  },
};

describe("schema validator", () => {
  it("accepts valid arguments", () => {
    expect(validateAgainstSchema(schema, { name: "Mug", qty: 3, size: "m", tags: ["a"], gift: true, price: 9.5 })).toEqual([]);
  });

  it("reports every problem with its path", () => {
    const issues = validateAgainstSchema(schema, { name: "M", qty: 2.5, size: "xl", tags: ["a", 2, "c"], extra: 1 });
    expect(issues).toEqual(expect.arrayContaining([
      "arguments.name: must have at least length 2",
      "arguments.qty: expected integer, got number",
      'arguments.size: must be one of "s", "m", "l"',
      "arguments.tags[1]: expected string, got number",
      "arguments.tags: must have at most items 2",
      "arguments.extra: unknown property",
    ]));
  });

  it("reports missing required fields and wrong root type", () => {
    expect(validateAgainstSchema(schema, {})).toEqual(["arguments.name: required", "arguments.qty: required"]);
    expect(validateAgainstSchema(schema, [])).toEqual(["arguments: expected object, got array"]);
    expect(validateAgainstSchema(schema, { name: "Mug", qty: 11 })).toEqual(["arguments.qty: must be at most 10"]);
  });

  it("refuses unsupported schema keywords instead of ignoring them", () => {
    expect(() => assertSupportedSchema({ type: "object", oneOf: [] })).toThrow(/oneOf/);
    expect(() => assertSupportedSchema({ type: "null" })).toThrow(/type must be/);
  });
});

const echo = defineTool<{ name: string; qty: number }>({
  name: "order_item", description: "Order an item.", parameters: schema,
  run: (args) => ({ ordered: args.name, qty: args.qty }),
});

describe("defineTool", () => {
  it("runs with valid arguments", async () => {
    expect(await echo.run({ name: "Mug", qty: 2 })).toEqual({ ordered: "Mug", qty: 2 });
  });

  it("rejects invalid arguments before run", async () => {
    await expect(echo.run({ name: "Mug", qty: 0 })).rejects.toThrow(/Invalid arguments for order_item: arguments.qty: must be at least 1/);
  });

  it("fails early on a bad name or a non-object schema", () => {
    expect(() => defineTool({ name: "bad name", description: "x", parameters: { type: "object" }, run: () => 1 })).toThrow();
    try {
      defineTool({ name: "ok", description: "x", parameters: { type: "string" }, run: () => 1 });
    } catch (error) {
      expect(isKitError(error) && error.code).toBe("tool_bad_parameters");
    }
  });
});

describe("guardMoneyAction", () => {
  const refund = defineTool<{ cents: number }>({ name: "refund", description: "Refund cents.",
    parameters: { type: "object", required: ["cents"], properties: { cents: { type: "integer" } } },
    run: (args) => ({ refunded: args.cents }) });
  const guard = guardMoneyAction({ limit: 5000, amountOf: (a) => (a as { cents: number }).cents });

  it("lets amounts up to the limit through", async () => {
    expect(await guard(refund).run({ cents: 5000 })).toEqual({ refunded: 5000 });
  });

  it("turns amounts above the limit into needs_approval without running the tool", async () => {
    const result = await guard(refund).run({ cents: 5001 });
    expect(result).toMatchObject({ status: "needs_approval", amount: 5001, limit: 5000 });
  });

  it("honours an explicit approval and rejects non-integer cents", async () => {
    const approved = { limit: 100, amountOf: (a: unknown) => (a as { cents: number }).cents, isApproved: () => true };
    expect(checkMoneyAction(approved, { cents: 999 })).toBeUndefined();
    expect(() => checkMoneyAction({ limit: 1, amountOf: () => 1.5 }, {})).toThrow(/whole number of cents/);
  });
});

describe("runAgent loop (live)", () => {
  it.skipIf(apiKey === undefined)("live: invalid arguments are fed back and the model corrects itself", async () => {
    const client = createOpenRouter({ apiKey: apiKey ?? "x" });
    const pick = defineTool<{ size: string }>({ name: "pick_size", description: "Pick a size.",
      parameters: { type: "object", required: ["size"], properties: { size: { type: "string", enum: ["s", "m", "l"] } } },
      run: (args) => ({ picked: args.size }) });
    const result = await runAgent({ client, maxSteps: 5, maxTokens: 200, tools: [pick],
      system: "Call pick_size. Your FIRST call must use size 'xxl' on purpose. If the tool reports an error, call it again with a valid size. Then answer in one word.",
      messages: [{ role: "user", content: "Go." }] });
    expect(result.steps[0]?.ok).toBe(false);
    const first = JSON.parse(result.steps[0]?.output ?? "{}") as { error: string };
    expect(first.error).toContain('arguments.size: must be one of "s", "m", "l"');
    expect(result.steps.some((s) => s.ok)).toBe(true);
    expect(result.finished).toBe(true);
  });

  it.skipIf(apiKey === undefined)("live: a guarded money tool above the limit is flagged needsApproval", async () => {
    const client = createOpenRouter({ apiKey: apiKey ?? "x" });
    const refund = guardMoneyAction({ limit: 1000, amountOf: (a) => (a as { cents: number }).cents })(defineTool<{ cents: number }>({
      name: "refund", description: "Refund an amount in cents.",
      parameters: { type: "object", required: ["cents"], properties: { cents: { type: "integer" } } },
      run: () => ({ refunded: true }) }));
    const result = await runAgent({ client, maxSteps: 4, maxTokens: 200, tools: [refund],
      system: "Use the refund tool for refund requests, then answer in one sentence.",
      messages: [{ role: "user", content: "Refund 25000 cents to me." }] });
    expect(result.steps.some((s) => s.needsApproval && s.ok)).toBe(true);
    expect(result.steps.every((s) => !s.output.includes("refunded\":true"))).toBe(true);
  });
});

describe("createOpenRouter", () => {
  it("uses the verified default model and refuses an empty key", () => {
    expect(DEFAULT_MODEL).toBe("anthropic/claude-sonnet-5.5");
    expect(() => createOpenRouter({ apiKey: "" })).toThrow(/apiKey/);
  });

  it.skipIf(apiKey === undefined)("live: fails with a readable error and an ok:false record on a bad key", async () => {
    const records: CallRecord[] = [];
    const client = createOpenRouter({ apiKey: "sk-or-v1-invalid", onCall: (r) => { records.push(r); } });
    await expect(client.complete({ messages: [{ role: "user", content: "hi" }], maxTokens: 5 })).rejects.toThrow(/HTTP 401/);
    expect(records).toHaveLength(1);
    expect(records[0]?.ok).toBe(false);
  });

  it.skipIf(apiKey === undefined)("live: a real tool call round trip with cost accounting", async () => {
    const records: CallRecord[] = [];
    const client = createOpenRouter({ apiKey: apiKey ?? "x", onCall: (r) => { records.push(r); } });
    const add = defineTool<{ a: number; b: number }>({ name: "add", description: "Adds two integers and returns the sum.",
      parameters: { type: "object", required: ["a", "b"], properties: { a: { type: "integer" }, b: { type: "integer" } } },
      run: (args) => ({ sum: args.a + args.b }) });
    const result = await runAgent({ client, system: "Always use the add tool for arithmetic. Answer in one short sentence.",
      messages: [{ role: "user", content: "What is 1234 + 4321?" }], tools: [add], maxSteps: 4, maxTokens: 200 });
    expect(result.steps.some((s) => s.call.name === "add" && s.ok)).toBe(true);
    expect(result.finished).toBe(true);
    expect(result.text.replace(/[,.\s]/g, "")).toContain("5555");
    expect(records.length).toBe(result.records.length);
    expect(result.usage.promptTokens).toBeGreaterThan(0);
    expect(result.records.every((r) => r.costUsd !== undefined && r.costUsd > 0)).toBe(true);
    expect(result.costUsd).toBeGreaterThan(0);
  });
});
