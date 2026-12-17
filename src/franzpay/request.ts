/** The one place that talks HTTP to FranzPay: used by the client and by the setup helpers. */
import { fail } from "../errors/index.ts";

export const DEFAULT_API_BASE = "https://franzpay.franzai.com/v1";

export interface ApiOptions {
  readonly apiBase?: string;
  readonly fetch?: typeof globalThis.fetch;
}

export interface RequestSpec {
  readonly method: "GET" | "POST";
  readonly path: string;
  readonly body?: unknown;
  /** Secret key for the Authorization header; leave out for public calls. */
  readonly key?: string | undefined;
  readonly idempotencyKey?: string | undefined;
  /** What to tell the developer when FranzPay sends no `fix` itself. */
  readonly hint?: string;
}

interface ErrorBody {
  readonly error?: { readonly code?: string; readonly message?: string; readonly fix?: string };
}

const LOCAL_HOSTS = ["localhost", "127.0.0.1", "[::1]"];
const DEFAULT_HINT = "Retry in a moment. If it keeps failing, check https://franzpay.franzai.com/health.";

/** Secret keys travel to this address: https only, plain http just for a server on this machine. */
const baseUrl = (apiBase: string = DEFAULT_API_BASE): string => {
  const url = URL.canParse(apiBase) ? new URL(apiBase) : undefined;
  if (url?.protocol === "https:" || (url?.protocol === "http:" && LOCAL_HOSTS.includes(url.hostname))) {
    return apiBase.replace(/\/+$/, "");
  }
  return fail({ code: "franzpay_bad_api_base", message: `apiBase "${apiBase}" is not an https address.`,
    fix: `Use ${DEFAULT_API_BASE}. Plain http is allowed only for localhost.` });
};

/** An id from a URL or an event, checked before it becomes part of a path. */
export const pathId = (id: string): string =>
  /^[A-Za-z0-9_-]+$/.test(id) ? id
    : fail({ code: "franzpay_bad_id", message: "This is not a FranzPay id.", fix: "Pass an id such as cs_... unchanged." });

const parseJson = async (response: Response): Promise<unknown> => {
  const text = await response.text();
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed === "object" && parsed !== null) return parsed;
  } catch {
    // reported below, together with JSON that is not an object
  }
  return fail({
    code: "franzpay_bad_response", status: 502, internal: true, message: `FranzPay answered ${response.status} without a JSON object.`,
    fix: "Check https://franzpay.franzai.com/health and that apiBase ends in /v1.", details: { body: text.slice(0, 200) },
  });
};

const send = async (fetchFn: typeof globalThis.fetch, url: string, init: RequestInit): Promise<Response> => {
  try {
    return await fetchFn(url, init);
  } catch (cause) {
    return fail({
      code: "franzpay_unreachable", status: 502, internal: true, message: `FranzPay could not be reached: ${String(cause)}`,
      fix: "Check the network and apiBase, then retry.",
    });
  }
};

/** Sends one request and returns the JSON answer. Every failure is a KitError (`franzpay_<code>`, status = HTTP status). */
export const requestJson = async <T>(options: ApiOptions, spec: RequestSpec): Promise<T> => {
  const headers: Record<string, string> = {};
  if (spec.key !== undefined) headers["authorization"] = `Bearer ${spec.key}`;
  if (spec.body !== undefined) headers["content-type"] = "application/json";
  if (spec.idempotencyKey !== undefined) headers["idempotency-key"] = spec.idempotencyKey;
  const init: RequestInit = { method: spec.method, headers };
  if (spec.body !== undefined) init.body = JSON.stringify(spec.body);
  const response = await send(options.fetch ?? globalThis.fetch.bind(globalThis), `${baseUrl(options.apiBase)}${spec.path}`, init);
  const json = await parseJson(response);
  if (response.ok) return json as T;
  const error = (json as ErrorBody).error ?? {};
  return fail({
    code: `franzpay_${error.code ?? "error"}`, status: response.status, internal: true,
    message: `FranzPay answered ${response.status}: ${error.message ?? "unknown error"}`,
    fix: error.fix ?? spec.hint ?? DEFAULT_HINT,
  });
};
