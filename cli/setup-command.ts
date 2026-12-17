import { createTestMerchant, createWebhookEndpoint, newTestBuyer } from "../src/franzpay/setup.ts";
import { appendEnv, existingKeys, isGitIgnored, readEnvFile } from "./envfile.ts";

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

const WEBHOOK_KEY = "FRANZPAY_WEBHOOK_SECRET";

const badWebhookUrl = (url: string | undefined): boolean => url !== undefined && !(URL.canParse(url) && new URL(url).protocol === "https:");

const addWebhook = async (envFile: string, secretKey: string, flags: SetupFlags): Promise<void> => {
  const webhook = await createWebhookEndpoint(secretKey, { url: flags["webhook-url"] ?? "", events: WEBHOOK_EVENTS, ...apiOptions(flags) });
  appendEnv(envFile, { [WEBHOOK_KEY]: webhook.secret });
};

/** Keys are there, the webhook is not: registers only the webhook for the existing merchant, no new signup. */
const canAddWebhook = (taken: readonly string[], flags: SetupFlags): boolean =>
  flags["webhook-url"] !== undefined && taken.includes("FRANZPAY_SECRET_KEY") && !taken.includes(WEBHOOK_KEY);

/**
 * Creates merchant (+ webhook) + buyer and appends the keys to the env file. Every key is written as soon as it exists,
 * because FranzPay shows it only once. Returns the lines to print: no secrets.
 */
export const runSetup = async (flags: SetupFlags): Promise<readonly string[]> => {
  const name = flags.name?.trim() ?? "";
  if (name === "") return ["FAIL: --name is required. Example: shopkit franzpay-setup --name \"My Shop\""];
  const envFile = flags["env"] ?? ".env";
  const options = apiOptions(flags);
  const taken = existingKeys(envFile, Object.fromEntries(SETUP_KEYS.map((key) => [key, ""])));
  if (badWebhookUrl(flags["webhook-url"])) {
    return [`FAIL: --webhook-url must be a public https address, got ${flags["webhook-url"]}. Nothing was created. Leave it out to work without a webhook.`];
  }
  if (canAddWebhook(taken, flags)) {
    await addWebhook(envFile, readEnvFile(envFile)["FRANZPAY_SECRET_KEY"] as string, flags);
    return [`written to ${envFile}: ${WEBHOOK_KEY} (existing account kept)`];
  }
  if (taken.length > 0) {
    return [`FAIL: ${envFile} already has ${taken.join(", ")}. Nothing was created or changed. Remove those lines (or use another --env) and run again.`];
  }
  const merchant = await createTestMerchant({ name, ...options });
  appendEnv(envFile, { FRANZPAY_SECRET_KEY: merchant.secretKey, FRANZPAY_PUBLISHABLE_KEY: merchant.publishableKey });
  if (flags["webhook-url"] !== undefined) await addWebhook(envFile, merchant.secretKey, flags);
  const { card } = await newTestBuyer(options);
  appendEnv(envFile, {
    FRANZPAY_TEST_CARD_NUMBER: card.number, FRANZPAY_TEST_CARD_CVC: card.cvc,
    FRANZPAY_TEST_CARD_EXP: `${String(card.exp_month).padStart(2, "0")}/${card.exp_year}`,
  });
  const written = SETUP_KEYS.filter((key) => key !== WEBHOOK_KEY || flags["webhook-url"] !== undefined);
  const lines = [`written to ${envFile}: ${written.join(", ")}`];
  if (isGitIgnored(envFile) === false) lines.push(`WARN: ${envFile} is not gitignored. Add it to .gitignore before you commit: these keys are secrets.`);
  if (flags["webhook-url"] === undefined) lines.push("note: no --webhook-url given, so FRANZPAY_WEBHOOK_SECRET was not written. Fine without a webhook; add one later with the same command plus --webhook-url.");
  return lines;
};
