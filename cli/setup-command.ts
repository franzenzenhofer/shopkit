import { createTestMerchant, createWebhookEndpoint, newTestBuyer } from "../src/franzpay/setup.ts";
import { appendEnv, existingKeys, isGitIgnored } from "./envfile.ts";

export interface SetupFlags {
  readonly name?: string;
  readonly "webhook-url"?: string;
  readonly "env"?: string;
  readonly "api-base"?: string;
}

export const WEBHOOK_EVENTS = ["checkout.session.completed"] as const;

/** Every variable `franzpay-setup` may write. */
export const SETUP_KEYS = [
  "FRANZPAY_SECRET_KEY", "FRANZPAY_PUBLISHABLE_KEY", "FRANZPAY_WEBHOOK_SECRET",
  "FRANZPAY_TEST_CARD_NUMBER", "FRANZPAY_TEST_CARD_EXP", "FRANZPAY_TEST_CARD_CVC",
] as const;

const apiOptions = (flags: SetupFlags): { apiBase?: string } => (flags["api-base"] === undefined ? {} : { apiBase: flags["api-base"] });

/** Creates merchant (+ webhook) + buyer and appends the keys to the env file. Returns the lines to print: no secrets. */
export const runSetup = async (flags: SetupFlags): Promise<readonly string[]> => {
  const name = flags.name?.trim() ?? "";
  if (name === "") return ["FAIL: --name is required. Example: shopkit franzpay-setup --name \"My Shop\""];
  const envFile = flags["env"] ?? ".env";
  const options = apiOptions(flags);
  const taken = existingKeys(envFile, Object.fromEntries(SETUP_KEYS.map((key) => [key, ""])));
  if (taken.length > 0) {
    return [`FAIL: ${envFile} already has ${taken.join(", ")}. Nothing was created or changed. Remove those lines (or use another --env) and run again.`];
  }
  const merchant = await createTestMerchant({ name, ...options });
  const entries: Record<string, string> = {
    FRANZPAY_SECRET_KEY: merchant.secretKey, FRANZPAY_PUBLISHABLE_KEY: merchant.publishableKey,
  };
  if (flags["webhook-url"] !== undefined) {
    const webhook = await createWebhookEndpoint(merchant, { url: flags["webhook-url"], events: WEBHOOK_EVENTS, ...options });
    entries["FRANZPAY_WEBHOOK_SECRET"] = webhook.secret;
  }
  const buyer = await newTestBuyer(options);
  entries["FRANZPAY_TEST_CARD_NUMBER"] = buyer.card.number;
  entries["FRANZPAY_TEST_CARD_EXP"] = `${String(buyer.card.exp_month).padStart(2, "0")}/${buyer.card.exp_year}`;
  entries["FRANZPAY_TEST_CARD_CVC"] = buyer.card.cvc;
  appendEnv(envFile, entries);
  const lines = [`written to ${envFile}: ${Object.keys(entries).join(", ")}`];
  if (isGitIgnored(envFile) === false) lines.push(`WARN: ${envFile} is not gitignored. Add it to .gitignore before you commit: these keys are secrets.`);
  if (flags["webhook-url"] === undefined) lines.push("note: no --webhook-url given, so FRANZPAY_WEBHOOK_SECRET was not written.");
  return lines;
};
