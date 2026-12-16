import { fail } from "../errors/index.ts";
import { assertSupportedSchema, validateAgainstSchema } from "./schema.ts";
import type { Tool } from "./types.ts";

export interface ToolDefinition<A> {
  readonly name: string;
  readonly description: string;
  /** JSON Schema of the arguments; must be `type: "object"`. */
  readonly parameters: Readonly<Record<string, unknown>>;
  readonly run: (args: A) => unknown | Promise<unknown>;
}

const NAME_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;

/**
 * Defines a tool the model can call. The arguments are validated against `parameters` before `run`; invalid
 * arguments throw an Error listing every problem, which `runAgent` feeds back to the model so it can correct itself.
 */
export const defineTool = <A = Record<string, unknown>>(definition: ToolDefinition<A>): Tool => {
  if (!NAME_PATTERN.test(definition.name)) {
    fail({ code: "tool_bad_name", message: `Tool name '${definition.name}' is invalid.`, fix: "Use 1-64 letters, digits, _ or -." });
  }
  assertSupportedSchema(definition.parameters);
  if (definition.parameters["type"] !== "object") {
    fail({ code: "tool_bad_parameters", message: `Tool '${definition.name}': parameters must have type "object".`,
      fix: 'Wrap the arguments in { type: "object", properties: {...} }.' });
  }
  return {
    spec: { name: definition.name, description: definition.description, parameters: definition.parameters },
    run: async (args) => {
      const issues = validateAgainstSchema(definition.parameters, args);
      if (issues.length > 0) throw new Error(`Invalid arguments for ${definition.name}: ${issues.join("; ")}`);
      return definition.run(args as A);
    },
  };
};
