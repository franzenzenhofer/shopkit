import { isKitError } from "../errors/index.ts";

/** JSON response with `content-type: application/json; charset=utf-8`. `init` is a normal ResponseInit. */
export const json = (data: unknown, init: ResponseInit = {}): Response => {
  const headers = new Headers(init.headers);
  if (!headers.has("content-type")) headers.set("content-type", "application/json; charset=utf-8");
  return new Response(JSON.stringify(data), { ...init, headers });
};

/** KitError -> its status and `toJSON()`; anything else -> 500 with a generic message (details are never leaked). */
export const errorResponse = (error: unknown): Response => {
  if (isKitError(error)) return json(error.toJSON(), { status: error.status });
  return json({ error: { code: "internal_error", message: "Internal server error.",
    fix: "Try again later; if it persists, check the server logs.", details: {} } }, { status: 500 });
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

const withHeaders = (response: Response, extra: Readonly<Record<string, string>>): Response => {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(extra)) headers.set(name, value);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
};

const originHeaders = (options: CorsOptions): Record<string, string> => {
  const origin = allowedOrigin(options);
  if (origin === undefined) return {};
  return origin === "*" ? { "access-control-allow-origin": "*" } : { "access-control-allow-origin": origin, vary: "Origin" };
};

/** Returns a copy of `response` with CORS headers when the request's origin is allowed; unchanged otherwise. */
export const cors = (response: Response, options: CorsOptions): Response => {
  const headers = originHeaders(options);
  return Object.keys(headers).length === 0 ? response : withHeaders(response, headers);
};

/** Answers a CORS preflight (OPTIONS with `Access-Control-Request-Method`) with 204; returns `undefined` for any other request. */
export const preflight = (request: Request, options: Omit<CorsOptions, "request">): Response | undefined => {
  if (request.method !== "OPTIONS" || request.headers.get("access-control-request-method") === null) return undefined;
  const allowed = originHeaders({ ...options, request });
  if (Object.keys(allowed).length === 0) return new Response(null, { status: 204 });
  return new Response(null, { status: 204, headers: {
    ...allowed,
    "access-control-allow-methods": (options.methods ?? DEFAULT_METHODS).join(", "),
    "access-control-allow-headers": options.headers?.join(", ")
      ?? request.headers.get("access-control-request-headers") ?? DEFAULT_HEADERS,
    "access-control-max-age": String(options.maxAgeSeconds ?? DEFAULT_MAX_AGE),
  } });
};
