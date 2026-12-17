import { fail } from "../errors/index.ts";

/**
 * A small validator for the JSON Schema subset tools need (no library, no zod):
 * type object (properties, required, additionalProperties: false), string (minLength, maxLength, enum),
 * number / integer (minimum, maximum, enum), boolean, array (items, minItems, maxItems), enum on any type.
 */
type Schema = Readonly<Record<string, unknown>>;

const TYPES = ["object", "string", "number", "integer", "boolean", "array"];
const KEYWORDS = new Set(["type", "description", "enum", "properties", "required", "additionalProperties", "items",
  "minLength", "maxLength", "minimum", "maximum", "minItems", "maxItems", "default", "title"]);

const isRecord = (value: unknown): value is Schema => typeof value === "object" && value !== null && !Array.isArray(value);

const unsupported = (path: string, what: string): never =>
  fail({ code: "schema_unsupported", message: `Schema at ${path}: ${what}`,
    fix: `Use only type object/string/number/integer/boolean/array, enum, required, items and min/max keywords.` });

/** Throws `schema_unsupported` when a schema uses anything the validator does not enforce (fail early, no silent skip). */
export const assertSupportedSchema = (schema: unknown, path = "parameters"): void => {
  if (!isRecord(schema)) return unsupported(path, "is not an object.");
  const type = schema["type"];
  if (typeof type !== "string" || !TYPES.includes(type)) return unsupported(path, `type must be one of ${TYPES.join(", ")}.`);
  for (const key of Object.keys(schema)) {
    if (!KEYWORDS.has(key)) unsupported(path, `keyword '${key}' is not supported.`);
  }
  if (schema["additionalProperties"] !== undefined && typeof schema["additionalProperties"] !== "boolean") {
    unsupported(path, "additionalProperties must be true or false.");
  }
  if (isRecord(schema["properties"])) {
    Object.entries(schema["properties"]).forEach(([name, child]) => assertSupportedSchema(child, `${path}.${name}`));
  }
  if (schema["items"] !== undefined) assertSupportedSchema(schema["items"], `${path}[]`);
};

const describe = (value: unknown): string => (Array.isArray(value) ? "array" : value === null ? "null" : typeof value);

const typeIssue = (type: string, value: unknown, path: string): string | undefined => {
  const ok = type === "integer" ? Number.isInteger(value)
    : type === "number" ? typeof value === "number" && Number.isFinite(value)
      : type === "array" ? Array.isArray(value)
        : type === "object" ? isRecord(value) : typeof value === type;
  return ok ? undefined : `${path}: expected ${type}, got ${describe(value)}`;
};

const enumIssue = (schema: Schema, value: unknown, path: string): string | undefined => {
  const allowed = schema["enum"];
  if (!Array.isArray(allowed) || allowed.includes(value)) return undefined;
  return `${path}: must be one of ${allowed.map((v) => JSON.stringify(v)).join(", ")}`;
};

const rangeIssues = (schema: Schema, value: unknown, path: string): readonly string[] => {
  const out: string[] = [];
  const size = typeof value === "string" || Array.isArray(value) ? value.length : undefined;
  const bound = (key: string): number | undefined => (typeof schema[key] === "number" ? schema[key] : undefined);
  const check = (actual: number | undefined, key: string, low: boolean, label: string): void => {
    const limit = bound(key);
    if (actual === undefined || limit === undefined) return;
    if (low ? actual < limit : actual > limit) out.push(`${path}: ${label} ${limit}`);
  };
  check(size, "minLength", true, "must have at least length");
  check(size, "maxLength", false, "must have at most length");
  check(size, "minItems", true, "must have at least items");
  check(size, "maxItems", false, "must have at most items");
  check(typeof value === "number" ? value : undefined, "minimum", true, "must be at least");
  check(typeof value === "number" ? value : undefined, "maximum", false, "must be at most");
  return out;
};

/** Own fields only: names every object inherits ("constructor", "toString") are neither given nor allowed. */
const own = (record: Schema, name: string): unknown => (Object.hasOwn(record, name) ? record[name] : undefined);

const objectIssues = (schema: Schema, value: Schema, path: string): readonly string[] => {
  const properties = isRecord(schema["properties"]) ? schema["properties"] : {};
  const required = Array.isArray(schema["required"]) ? schema["required"] : [];
  const missing = required.filter((name): name is string => typeof name === "string" && own(value, name) === undefined)
    .map((name) => `${path}.${name}: required`);
  const closed = schema["additionalProperties"] === false;
  const extra = Object.keys(value).filter((key) => key === "__proto__" || (closed && !Object.hasOwn(properties, key)))
    .map((key) => `${path}.${key}: unknown property`);
  const nested = Object.entries(properties).flatMap(([name, child]) =>
    own(value, name) === undefined ? [] : issuesOf(child, value[name], `${path}.${name}`));
  return [...missing, ...extra, ...nested];
};

const issuesOf = (schema: unknown, value: unknown, path: string): readonly string[] => {
  if (!isRecord(schema)) return [];
  const type = schema["type"];
  const wrong = typeof type === "string" ? typeIssue(type, value, path) : undefined;
  if (wrong !== undefined) return [wrong];
  const notInEnum = enumIssue(schema, value, path);
  if (notInEnum !== undefined) return [notInEnum];
  const ranges = rangeIssues(schema, value, path);
  if (type === "object" && isRecord(value)) return [...ranges, ...objectIssues(schema, value, path)];
  if (type === "array" && Array.isArray(value)) {
    return [...ranges, ...value.flatMap((item, i) => issuesOf(schema["items"], item, `${path}[${i}]`))];
  }
  return ranges;
};

/** All problems of `value` against `schema` as readable lines; empty = valid. Paths start at `arguments`. */
export const validateAgainstSchema = (schema: unknown, value: unknown): readonly string[] =>
  issuesOf(schema, value, "arguments");
