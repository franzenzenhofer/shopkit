import { fail } from "../errors/index.ts";
import { validateAgainstSchema, assertSupportedSchema } from "../ai/schema.ts";

export const DEFAULT_MAX_BODY_BYTES = 1_000_000;

export interface ReadOptions {
  /** Largest accepted body in bytes (default 1,000,000). */
  readonly maxBytes?: number;
}

const tooLarge = (maxBytes: number): never =>
  fail({ code: "http_body_too_large", status: 413, message: `The request body is larger than ${maxBytes} bytes.`,
    fix: `Send a body of at most ${maxBytes} bytes.`, details: { maxBytes } });

/** Reads the body as UTF-8 text and stops as soon as it grows past `maxBytes` (never buffers an oversized body). */
export const readBodyText = async (request: Request, options: ReadOptions = {}): Promise<string> => {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BODY_BYTES;
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) tooLarge(maxBytes);
  if (request.body === null) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      tooLarge(maxBytes);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
};

const isJsonType = (contentType: string | null): boolean => {
  const type = (contentType ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  return type === "application/json" || type.endsWith("+json");
};

/**
 * Parses a JSON request body and validates it against a JSON Schema (the `ai` module's subset).
 * Throws KitError 415 (wrong content-type), 413 (too large), 400 (bad JSON or schema issues, `details.issues`).
 */
export const readJson = async <T>(request: Request, schema: unknown, options: ReadOptions = {}): Promise<T> => {
  try {
    assertSupportedSchema(schema, "body");
  } catch (error) {
    return fail({ code: "http_schema_unsupported", status: 500, message: (error as Error).message,
      fix: "Fix the schema passed to readJson(): use only the keywords the ai module validator supports." });
  }
  if (!isJsonType(request.headers.get("content-type"))) {
    fail({ code: "http_unsupported_media_type", status: 415,
      message: `Content-Type must be application/json, got '${request.headers.get("content-type") ?? "none"}'.`,
      fix: "Send the header 'Content-Type: application/json'." });
  }
  const text = await readBodyText(request, options);
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return fail({ code: "http_invalid_json", status: 400, message: "The request body is not valid JSON.",
      fix: "Send a valid JSON document." });
  }
  const issues = validateAgainstSchema(schema, value).map((line) => line.replace(/^arguments/, "body"));
  if (issues.length > 0) {
    fail({ code: "http_invalid_body", status: 400, message: `The request body is invalid: ${issues.join("; ")}`,
      fix: "Fix the listed fields and send the request again.", details: { issues } });
  }
  return value as T;
};
