import { fail } from "../errors/index.ts";
import type {
  CheckoutSession, CreateCheckoutSessionInput, CreateRefundInput, FranzPayEvent, ListEventsInput, ListPaymentsInput,
  Page, Payment, Refund,
} from "./types.ts";

export const DEFAULT_API_BASE = "https://franzpay.franzai.com/v1";

export interface FranzPayOptions {
  readonly secretKey: string;
  readonly apiBase?: string;
  readonly fetch?: typeof globalThis.fetch;
}

export interface FranzPay {
  readonly createCheckoutSession: (input: CreateCheckoutSessionInput) => Promise<CheckoutSession>;
  readonly getCheckoutSession: (id: string) => Promise<CheckoutSession>;
  readonly createRefund: (input: CreateRefundInput) => Promise<Refund>;
  readonly listEvents: (input?: ListEventsInput) => Promise<Page<FranzPayEvent>>;
  readonly listPayments: (input?: ListPaymentsInput) => Promise<Page<Payment>>;
}

interface RequestSpec {
  readonly method: "GET" | "POST";
  readonly path: string;
  readonly body?: unknown;
  readonly idempotencyKey?: string | undefined;
}

interface ErrorBody {
  readonly error?: { readonly code?: string; readonly message?: string; readonly fix?: string };
}

const parseJson = async (response: Response): Promise<unknown> => {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    return fail({
      code: "franzpay_bad_response", status: 502, message: `FranzPay answered ${response.status} without JSON.`,
      fix: "Check https://franzpay.franzai.com/health and that apiBase ends in /v1.", details: { body: text.slice(0, 200) },
    });
  }
};

const send = async (fetchFn: typeof globalThis.fetch, url: string, init: RequestInit): Promise<Response> => {
  try {
    return await fetchFn(url, init);
  } catch (cause) {
    return fail({
      code: "franzpay_unreachable", status: 502, message: `FranzPay could not be reached: ${String(cause)}`,
      fix: "Check the network and apiBase, then retry.",
    });
  }
};

const requestFn = (options: FranzPayOptions) => {
  if (!options.secretKey.startsWith("sk_")) {
    fail({
      code: "franzpay_bad_key", message: "secretKey must be a FranzPay secret key (sk_fes_...).",
      fix: "Use the secret_key from POST /v1/accounts, never the pk_ publishable key.",
    });
  }
  const base = (options.apiBase ?? DEFAULT_API_BASE).replace(/\/+$/, "");
  const fetchFn = options.fetch ?? globalThis.fetch.bind(globalThis);
  return async <T>(spec: RequestSpec): Promise<T> => {
    const headers: Record<string, string> = { authorization: `Bearer ${options.secretKey}` };
    if (spec.body !== undefined) headers["content-type"] = "application/json";
    if (spec.idempotencyKey !== undefined) headers["idempotency-key"] = spec.idempotencyKey;
    const init: RequestInit = { method: spec.method, headers };
    if (spec.body !== undefined) init.body = JSON.stringify(spec.body);
    const response = await send(fetchFn, `${base}${spec.path}`, init);
    const json = await parseJson(response);
    if (response.ok) return json as T;
    const error = (json as ErrorBody).error ?? {};
    return fail({
      code: `franzpay_${error.code ?? "error"}`, status: response.status,
      message: `FranzPay answered ${response.status}: ${error.message ?? "unknown error"}`,
      fix: error.fix ?? "Retry in a moment. If it keeps failing, check https://franzpay.franzai.com/health.",
    });
  };
};

const query = (params: Readonly<Record<string, string | number | undefined>>): string => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value !== undefined) search.set(key, String(value));
  const text = search.toString();
  return text === "" ? "" : `?${text}`;
};

/** A typed FranzPay client bound to one secret key. All I/O goes through the injected `fetch`. */
export const createFranzPay = (options: FranzPayOptions): FranzPay => {
  const request = requestFn(options);
  return {
    createCheckoutSession: (input) => request<CheckoutSession>({
      method: "POST", path: "/checkout/sessions", idempotencyKey: input.idempotencyKey,
      body: {
        line_items: input.lineItems, client_reference_id: input.clientReferenceId, metadata: input.metadata ?? {},
        success_url: input.successUrl, cancel_url: input.cancelUrl,
      },
    }),
    getCheckoutSession: (id) => request<CheckoutSession>({ method: "GET", path: `/checkout/sessions/${encodeURIComponent(id)}` }),
    createRefund: (input) => request<Refund>({
      method: "POST", path: "/refunds", idempotencyKey: input.idempotencyKey,
      body: { payment: input.payment, amount: input.amount, reason: input.reason },
    }),
    listEvents: (input = {}) => request<Page<FranzPayEvent>>({
      method: "GET", path: `/events${query({ after: input.after, limit: input.limit ?? 100, type: input.type })}`,
    }),
    listPayments: (input = {}) => request<Page<Payment>>({
      method: "GET", path: `/payments${query({ starting_after: input.startingAfter, limit: input.limit ?? 100 })}`,
    }),
  };
};

/** True only when FranzPay itself says the session is paid. */
export const isPaid = (session: CheckoutSession): boolean => session.payment_status === "paid";
