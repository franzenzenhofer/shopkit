import { isKitError } from "../errors/index.ts";

/** JSON response with `content-type: application/json; charset=utf-8`. `init` is a normal ResponseInit. */
export const json = (data: unknown, init: ResponseInit = {}): Response => {
  const headers = new Headers(init.headers);
  if (!headers.has("content-type")) headers.set("content-type", "application/json; charset=utf-8");
  return new Response(JSON.stringify(data), { ...init, headers });
};

export interface ErrorResponseOptions {
  /** Called with every error whose text is hidden from the visitor: write it to your log here. */
  readonly report?: (error: unknown) => void;
}

const SERVER_ERROR = 500;

/**
 * A KitError about the visitor's own request -> its status and `toJSON()`. Everything else (another exception, a status
 * of 500 or more, an error marked `internal` such as an answer of the payment service) -> a generic 5xx answer. Visitors
 * never see internal text; pass `report` to log it.
 */
export const errorResponse = (error: unknown, options: ErrorResponseOptions = {}): Response => {
  if (isKitError(error) && !error.internal && error.status < SERVER_ERROR) return json(error.toJSON(), { status: error.status });
  options.report?.(error);
  return json({ error: { code: isKitError(error) ? error.code : "internal_error", message: "Internal server error.",
    fix: "Try again later; if it persists, check the server logs.", details: {} } },
  { status: isKitError(error) ? Math.max(error.status, SERVER_ERROR) : SERVER_ERROR });
};

export interface CorsOptions {
  /** Allowed origins, or `"*"` for any. */
  readonly origins: readonly string[] | "*";
  /** The incoming request: its `Origin` header is matched against `origins`. Needed unless origins is `"*"`. */
  readonly request?: Request;
  readonly methods?: readonly string[];
  /** Default: whatever the preflight asks for, else `content-type, authorization, idempotency-key`. */
  readonly headers?: readonly string[];
  /** How long browsers may cache the preflight (default 600). */
  readonly maxAgeSeconds?: number;
}

const DEFAULT_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];
const DEFAULT_HEADERS = "content-type, authorization, idempotency-key";
const DEFAULT_MAX_AGE = 600;

const allowedOrigin = (options: CorsOptions): string | undefined => {
  if (options.origins === "*") return "*";
  const origin = options.request?.headers.get("origin") ?? null;
  return origin !== null && options.origins.includes(origin) ? origin : undefined;
};

/** Adds a name to `Vary` and keeps what is there: caches need every reason why an answer differs. */
const addVary = (headers: Headers, name: string): void => {
  const present = (headers.get("vary") ?? "").split(",").map((part) => part.trim()).filter((part) => part !== "");
  if (present.includes("*") || present.some((part) => part.toLowerCase() === name.toLowerCase())) return;
  headers.set("vary", [...present, name].join(", "));
};

/** Sets the CORS origin headers. With a list of origins the answer depends on the Origin, allowed or not. */
const setOrigin = (headers: Headers, options: CorsOptions): string | undefined => {
  const origin = allowedOrigin(options);
  if (options.origins !== "*") addVary(headers, "Origin");
  if (origin !== undefined) headers.set("access-control-allow-origin", origin);
  return origin;
};

/** Returns a copy of `response` with `Vary: Origin`, and with the CORS header when the request's origin is allowed. */
export const cors = (response: Response, options: CorsOptions): Response => {
  const headers = new Headers(response.headers);
  setOrigin(headers, options);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
};

/** Answers a CORS preflight (OPTIONS with `Access-Control-Request-Method`) with 204; returns `undefined` for any other request. */
export const preflight = (request: Request, options: Omit<CorsOptions, "request">): Response | undefined => {
  if (request.method !== "OPTIONS" || request.headers.get("access-control-request-method") === null) return undefined;
  const headers = new Headers();
  if (setOrigin(headers, { ...options, request }) === undefined) return new Response(null, { status: 204, headers });
  if (options.headers === undefined) addVary(headers, "Access-Control-Request-Headers");
  headers.set("access-control-allow-methods", (options.methods ?? DEFAULT_METHODS).join(", "));
  headers.set("access-control-allow-headers", options.headers?.join(", ")
    ?? request.headers.get("access-control-request-headers") ?? DEFAULT_HEADERS);
  headers.set("access-control-max-age", String(options.maxAgeSeconds ?? DEFAULT_MAX_AGE));
  return new Response(null, { status: 204, headers });
};
