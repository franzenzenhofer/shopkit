import { fail } from "../errors/index.ts";
import { isCents } from "../money/index.ts";
import { DEFAULT_API_BASE, pathId, requestJson, type ApiOptions, type RequestSpec } from "./request.ts";
import type {
  CheckoutSession, CreateCheckoutSessionInput, CreateRefundInput, FranzPayEvent, ListEventsInput, ListPaymentsInput,
  Page, Payment, Refund,
} from "./types.ts";

export { DEFAULT_API_BASE };

export interface FranzPayOptions extends ApiOptions {
  readonly secretKey: string;
}

export interface FranzPay {
  readonly createCheckoutSession: (input: CreateCheckoutSessionInput) => Promise<CheckoutSession>;
  readonly getCheckoutSession: (id: string) => Promise<CheckoutSession>;
  readonly createRefund: (input: CreateRefundInput) => Promise<Refund>;
  readonly listEvents: (input?: ListEventsInput) => Promise<Page<FranzPayEvent>>;
  readonly listPayments: (input?: ListPaymentsInput) => Promise<Page<Payment>>;
}

const checkKey = (secretKey: string): string =>
  secretKey.startsWith("sk_") ? secretKey
    : fail({
      code: "franzpay_bad_key", message: "secretKey must be a FranzPay secret key (sk_fes_...).",
      fix: "Use the secret_key from POST /v1/accounts, never the pk_ publishable key.",
    });

/** Leaving `amount` out refunds everything, so an amount that is there but broken must never count as left out. */
const checkRefundAmount = (input: CreateRefundInput): void => {
  if ("amount" in input && !isCents(input.amount, { min: 1 })) {
    fail({ code: "franzpay_bad_amount", message: `Refund amount ${String(input.amount)} is not a whole number of cents of 1 or more.`,
      fix: "Pass integer cents, or leave the amount key out to refund everything that is left." });
  }
};

const query = (params: Readonly<Record<string, string | number | undefined>>): string => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value !== undefined) search.set(key, String(value));
  const text = search.toString();
  return text === "" ? "" : `?${text}`;
};

/** A typed FranzPay client bound to one secret key. All I/O goes through the injected `fetch`. */
export const createFranzPay = (options: FranzPayOptions): FranzPay => {
  const key = checkKey(options.secretKey);
  const request = <T>(spec: RequestSpec): Promise<T> => requestJson<T>(options, { ...spec, key });
  return {
    createCheckoutSession: (input) => request<CheckoutSession>({
      method: "POST", path: "/checkout/sessions", idempotencyKey: input.idempotencyKey,
      body: {
        line_items: input.lineItems, client_reference_id: input.clientReferenceId, metadata: input.metadata ?? {},
        success_url: input.successUrl, cancel_url: input.cancelUrl,
      },
    }),
    getCheckoutSession: async (id) => request<CheckoutSession>({ method: "GET", path: `/checkout/sessions/${pathId(id)}` }),
    createRefund: async (input) => {
      checkRefundAmount(input);
      return request<Refund>({
        method: "POST", path: "/refunds", idempotencyKey: input.idempotencyKey,
        body: { payment: input.payment, amount: input.amount, reason: input.reason },
      });
    },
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
