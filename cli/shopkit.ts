#!/usr/bin/env node
import { parseArgs, UsageError } from "./args.ts";
import { runDoctor } from "./doctor-command.ts";
import { runSetup } from "./setup-command.ts";

const USAGE = [
  "shopkit - helpers for @franzai/shopkit",
  "",
  "  shopkit franzpay-setup --name \"My Shop\" [--webhook-url https://...] [--env .env]",
  "      Creates a FranzPay test merchant (+ webhook) and a test buyer; appends the keys to the env file.",
  "  shopkit doctor [--env .env]",
  "      Checks Node, the FranzPay key, the webhook secret and (if set) the OpenRouter key.",
  "",
  "Both accept --api-base <url> (default https://franzpay.franzai.com/v1). Signup is limited to ~40 per hour per IP.",
].join("\n");

const out = (lines: readonly string[]): void => {
  process.stdout.write(`${lines.join("\n")}\n`);
};

const main = async (argv: readonly string[]): Promise<number> => {
  const parsed = parseArgs(argv, ["name", "webhook-url", "env", "api-base"]);
  if (parsed.command === "franzpay-setup") {
    const lines = await runSetup(parsed.flags);
    out(lines);
    return lines[0]?.startsWith("FAIL") === true ? 1 : 0;
  }
  if (parsed.command === "doctor") {
    const checks = await runDoctor(parsed.flags, process.env, process.version);
    out(checks.map((check) => check.line));
    return checks.every((check) => check.ok) ? 0 : 1;
  }
  out([USAGE]);
  return parsed.command === undefined ? 0 : 2;
};

main(process.argv.slice(2)).then((code) => {
  process.exitCode = code;
}).catch((error: unknown) => {
  const fix = (error as { fix?: string }).fix;
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`FAIL: ${message}${fix === undefined ? "" : `\n  fix: ${fix}`}\n`);
  process.exitCode = error instanceof UsageError ? 2 : 1;
});
