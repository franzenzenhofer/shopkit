import { fail } from "../errors/index.ts";
import { DEFAULT_API_BASE } from "./client.ts";

/**
 * Test-account helpers: sign up fresh "(Test)" FranzPay accounts, register a webhook, play the buyer.
 * FranzPay limits signups to about 40 per hour per IP address (error `franzpay_signup_limit`, HTTP 429):
 * create one merchant and one buyer per test file or workshop seat, not one per test.
 */
export interface SetupOptions {
  readonly apiBase?: string;
  readonly fetch?: typeof globalThis.fetch;
}

export interface TestCard {
  readonly number: string;
  readonly exp_month: number;
  readonly exp_year: number;
  readonly cvc: string;
}

export interface CreateTestMerchantInput extends SetupOptions {
  /** Shop name; the account is named "(Test) <name>". */
  readonly name: string;
}

export interface TestMerchant {
  readonly accountId: string;
  readonly secretKey: string;
  readonly publishableKey: string;
  readonly name: string;
}

export interface TestBuyer extends TestMerchant {
  /** The buyer's play card (FES, number starts 9476). */
  readonly card: TestCard;
}

export interface CreateWebhookEndpointInput extends SetupOptions {
  readonly url: string;
  readonly events: readonly string[];
}

export interface WebhookEndpoint {
  readonly id: string;
  /** Signing secret (`whsec_...`), shown once: pass it to `verifyWebhook`. */
  readonly secret: string;
}

export interface PayWithTestCardInput extends SetupOptions {
  readonly sessionId: string;
  readonly card: TestCard;
}

interface SignupAnswer {
  readonly account: { readonly id: string };
  readonly card: TestCard;
  readonly secret_key: string;
  readonly publishable_key: string;
}

interface ErrorBody {
  readonly error?: { readonly code?: string; readonly message?: string; readonly fix?: string };
}

const TEST_PREFIX = "(Test) ";

const post = async (path: string, body: unknown, key: string | undefined, options: SetupOptions): Promise<unknown> => {
  const base = (options.apiBase ?? DEFAULT_API_BASE).replace(/\/+$/, "");
  const fetchFn = options.fetch ?? globalThis.fetch.bind(globalThis);
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (key !== undefined) headers["authorization"] = `Bearer ${key}`;
  let response: Response;
  try {
    response = await fetchFn(`${base}${path}`, { method: "POST", headers, body: JSON.stringify(body) });
  } catch (cause) {
    return fail({
      code: "franzpay_unreachable", status: 502, message: `FranzPay could not be reached: ${String(cause)}`,
      fix: "Check the network and apiBase, then retry.",
    });
  }
  const text = await response.text();
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return fail({
      code: "franzpay_bad_response", status: 502, message: `FranzPay answered ${response.status} without JSON.`,
      fix: "Check https://franzpay.franzai.com/health and that apiBase ends in /v1.", details: { body: text.slice(0, 200) },
    });
  }
  if (response.ok) return json;
  const error = (json as ErrorBody).error ?? {};
  return fail({
    code: `franzpay_${error.code ?? "error"}`, status: response.status,
    message: `FranzPay answered ${response.status}: ${error.message ?? "unknown error"}`,
    fix: error.fix ?? "Signups are limited to about 40 per hour per IP address: wait, or reuse an existing test account.",
  });
};

const signup = async (input: CreateTestMerchantInput): Promise<SignupAnswer> => {
  const name = input.name.trim();
  if (name === "" || name.length > 80 - TEST_PREFIX.length) {
    fail({ code: "franzpay_bad_name", message: "name must be 1 to 73 characters.", fix: "Pass a short shop name, e.g. 'My Shop'." });
  }
  return (await post("/accounts", { name: `${TEST_PREFIX}${name}` }, undefined, input)) as SignupAnswer;
};

/** Signs up a fresh "(Test) <name>" merchant account (2.000,00 FES, keys shown once). */
export const createTestMerchant = async (input: CreateTestMerchantInput): Promise<TestMerchant> => {
  const answer = await signup(input);
  return {
    accountId: answer.account.id, secretKey: answer.secret_key, publishableKey: answer.publishable_key,
    name: `${TEST_PREFIX}${input.name.trim()}`,
  };
};

/** Signs up a fresh "(Test)" buyer account and returns it with its play card. */
export const newTestBuyer = async (options: SetupOptions = {}): Promise<TestBuyer> => {
  const answer = await signup({ ...options, name: "Buyer" });
  return {
    accountId: answer.account.id, secretKey: answer.secret_key, publishableKey: answer.publishable_key,
    name: `${TEST_PREFIX}Buyer`, card: answer.card,
  };
};

/** Registers a webhook endpoint for a merchant (secret key or merchant object) and returns the signing secret. */
export const createWebhookEndpoint = async (
  merchant: string | { readonly secretKey: string }, input: CreateWebhookEndpointInput,
): Promise<WebhookEndpoint> => {
  const key = typeof merchant === "string" ? merchant : merchant.secretKey;
  const answer = (await post("/webhook_endpoints", { url: input.url, enabled_events: input.events }, key, input)) as
    { readonly id: string; readonly secret?: string };
  if (answer.secret === undefined) {
    fail({
      code: "franzpay_no_webhook_secret", status: 502, message: "FranzPay did not return a webhook signing secret.",
      fix: "Check https://franzpay.franzai.com/docs/webhooks for the current response shape.",
    });
  }
  return { id: answer.id, secret: answer.secret as string };
};

/** Pays an open checkout session with a FES play card (`pay_with_card`, no key needed). Returns the paid session. */
export const payWithTestCard = async (input: PayWithTestCardInput): Promise<{ readonly payment_status: string }> => {
  const { number, exp_month, exp_year, cvc } = input.card;
  const path = `/checkout/sessions/${encodeURIComponent(input.sessionId)}/pay_with_card`;
  return (await post(path, { number, exp_month, exp_year, cvc }, undefined, input)) as { readonly payment_status: string };
};
