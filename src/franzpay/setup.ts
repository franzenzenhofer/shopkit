import { fail } from "../errors/index.ts";
import { pathId, requestJson, type ApiOptions } from "./request.ts";

/**
 * Test-account helpers: sign up fresh "(Test)" FranzPay accounts, register a webhook, play the buyer.
 * FranzPay limits signups to about 40 per hour per IP address (error `franzpay_signup_limit`, HTTP 429):
 * create one merchant and one buyer per test file or workshop seat, not one per test.
 */
export type SetupOptions = ApiOptions;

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

const TEST_PREFIX = "(Test) ";
const SIGNUP_HINT = "Signups are limited to about 40 per hour per IP address: wait, or reuse an existing test account.";

const signup = async (input: CreateTestMerchantInput): Promise<SignupAnswer> => {
  const name = input.name.trim();
  if (name === "" || name.length > 80 - TEST_PREFIX.length) {
    fail({ code: "franzpay_bad_name", message: "name must be 1 to 73 characters.", fix: "Pass a short shop name, e.g. 'My Shop'." });
  }
  return requestJson<SignupAnswer>(input, { method: "POST", path: "/accounts", body: { name: `${TEST_PREFIX}${name}` }, hint: SIGNUP_HINT });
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
  const answer = await requestJson<{ readonly id: string; readonly secret?: string }>(input,
    { method: "POST", path: "/webhook_endpoints", body: { url: input.url, enabled_events: input.events }, key });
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
  const path = `/checkout/sessions/${pathId(input.sessionId)}/pay_with_card`;
  return requestJson(input, { method: "POST", path, body: { number, exp_month, exp_year, cvc } });
};
