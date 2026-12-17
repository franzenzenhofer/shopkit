import { createFranzPay } from "../src/franzpay/client.ts";
import { readEnvFile } from "./envfile.ts";

export interface DoctorFlags {
  readonly "env"?: string;
  readonly "api-base"?: string;
}

export interface Check {
  readonly ok: boolean;
  readonly line: string;
}

const MIN_NODE_MAJOR = 20;
const OPENROUTER_KEY_URL = "https://openrouter.ai/api/v1/key";

const result = (ok: boolean, label: string, fix: string): Check => ({ ok, line: ok ? `OK   ${label}` : `FAIL ${label} - fix: ${fix}` });

const checkNode = (version: string): Check => {
  const major = Number(version.replace(/^v/, "").split(".")[0]);
  return result(major >= MIN_NODE_MAJOR, `Node ${version} (needs >= ${MIN_NODE_MAJOR})`, `install Node ${MIN_NODE_MAJOR} or newer (https://nodejs.org).`);
};

const checkFranzPay = async (key: string | undefined, apiBase: string | undefined): Promise<Check> => {
  const fix = "run: shopkit franzpay-setup --name \"My Shop\" (or put a valid sk_fes_ key in FRANZPAY_SECRET_KEY).";
  if (key === undefined || key === "") return result(false, "FRANZPAY_SECRET_KEY is set", fix);
  try {
    const client = createFranzPay({ secretKey: key, ...(apiBase === undefined ? {} : { apiBase }) });
    await client.listPayments({ limit: 1 });
    return result(true, "FRANZPAY_SECRET_KEY works (FranzPay answered)", fix);
  } catch (cause) {
    return result(false, `FRANZPAY_SECRET_KEY works: ${(cause as Error).message}`, fix);
  }
};

const checkOpenRouter = async (key: string): Promise<Check> => {
  const fix = "create a key at https://openrouter.ai/keys and set OPENROUTER_API_KEY, or remove the variable.";
  try {
    const response = await fetch(OPENROUTER_KEY_URL, { headers: { authorization: `Bearer ${key}` } });
    return result(response.ok, `OPENROUTER_API_KEY works (HTTP ${response.status})`, fix);
  } catch (cause) {
    return result(false, `OPENROUTER_API_KEY works: ${String(cause)}`, "check the network connection.");
  }
};

/** Runs every check and returns one line per check, plus whether all passed. */
export const runDoctor = async (flags: DoctorFlags, processEnv: NodeJS.ProcessEnv, nodeVersion: string): Promise<readonly Check[]> => {
  const file = readEnvFile(flags["env"] ?? ".env");
  const get = (key: string): string | undefined => {
    const value = processEnv[key] ?? file[key];
    return value === "" ? undefined : value;
  };
  const checks: Check[] = [checkNode(nodeVersion), await checkFranzPay(get("FRANZPAY_SECRET_KEY"), flags["api-base"])];
  const secret = get("FRANZPAY_WEBHOOK_SECRET");
  checks.push(secret === undefined
    ? { ok: true, line: "OK   FRANZPAY_WEBHOOK_SECRET not set (optional: without a webhook, confirm on the success page and poll listEvents)" }
    : result(secret.startsWith("whsec_"), "FRANZPAY_WEBHOOK_SECRET looks right (whsec_...)",
      "remove the line, then run: shopkit franzpay-setup --name \"My Shop\" --webhook-url https://your-public-address.example/franzpay/webhook"));
  const openRouter = get("OPENROUTER_API_KEY");
  checks.push(openRouter === undefined
    ? { ok: true, line: "OK   OPENROUTER_API_KEY not set (optional, only for the ai module)" }
    : await checkOpenRouter(openRouter));
  return checks;
};
