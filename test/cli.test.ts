import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const run = promisify(execFile);
const CLI = resolve("cli/shopkit.ts");
let dir: string;

interface Outcome {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

const shopkit = async (args: readonly string[], env: NodeJS.ProcessEnv = {}): Promise<Outcome> => {
  try {
    const done = await run(process.execPath, [CLI, ...args], { cwd: dir, env: { PATH: process.env["PATH"] ?? "", NODE_OPTIONS: process.env["NODE_OPTIONS"] ?? "", ...env } });
    return { code: 0, stdout: done.stdout, stderr: done.stderr };
  } catch (cause) {
    const failed = cause as { code?: number; stdout?: string; stderr?: string };
    return { code: failed.code ?? 1, stdout: failed.stdout ?? "", stderr: failed.stderr ?? "" };
  }
};

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "shopkit-cli-"));
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("shopkit CLI (live FranzPay, child process)", () => {
  it("franzpay-setup writes the env file, prints no secrets, then refuses to overwrite", async () => {
    const local = await shopkit(["franzpay-setup", "--name", "CLI Shop", "--webhook-url", "http://127.0.0.1:3000/hook", "--env", ".env"]);
    expect(local.code).toBe(1);
    expect(local.stdout).toContain("must be a public https address");
    expect(existsSync(join(dir, ".env"))).toBe(false);

    const first = await shopkit(["franzpay-setup", "--name", "CLI Shop", "--env", ".env"]);
    expect(first.code).toBe(0);
    const polling = await shopkit(["doctor", "--env", ".env"]);
    expect(polling.stdout).toContain("OK   FRANZPAY_WEBHOOK_SECRET not set");
    expect(polling.code).toBe(0);

    const hook = await shopkit(["franzpay-setup", "--name", "CLI Shop", "--webhook-url", "https://example.com/hook", "--env", ".env"]);
    expect(hook.code).toBe(0);
    expect(hook.stdout).toContain("existing account kept");
    const content = readFileSync(join(dir, ".env"), "utf8");
    for (const key of ["FRANZPAY_SECRET_KEY", "FRANZPAY_PUBLISHABLE_KEY", "FRANZPAY_WEBHOOK_SECRET",
      "FRANZPAY_TEST_CARD_NUMBER", "FRANZPAY_TEST_CARD_EXP", "FRANZPAY_TEST_CARD_CVC"]) {
      expect(content).toContain(`${key}=`);
      expect(first.stdout + hook.stdout).toContain(key);
    }
    const secret = /FRANZPAY_SECRET_KEY=(\S+)/.exec(content)?.[1] ?? "";
    expect(secret).toMatch(/^sk_/);
    expect(first.stdout + first.stderr + hook.stdout + hook.stderr).not.toContain(secret);
    expect(first.stdout).toContain("written to .env:");

    const before = content;
    const second = await shopkit(["franzpay-setup", "--name", "CLI Shop", "--env", ".env"]);
    expect(second.code).toBe(1);
    expect(second.stdout).toContain("already has");
    expect(readFileSync(join(dir, ".env"), "utf8")).toBe(before);
  });

  it("doctor reports OK for the generated env file and FAIL for an empty one", async () => {
    const good = await shopkit(["doctor", "--env", ".env"]);
    expect(good.stdout).toContain("OK   FRANZPAY_SECRET_KEY works");
    expect(good.stdout).toContain("OK   FRANZPAY_WEBHOOK_SECRET");
    expect(good.stdout).not.toContain("FAIL");
    expect(good.code).toBe(0);

    writeFileSync(join(dir, "empty.env"), "");
    const bad = await shopkit(["doctor", "--env", "empty.env"]);
    expect(bad.code).toBe(1);
    expect(bad.stdout).toContain("FAIL FRANZPAY_SECRET_KEY is set - fix:");
    expect(existsSync(join(dir, ".env"))).toBe(true);
  });

  it("rejects unknown flags with exit code 2", async () => {
    const result = await shopkit(["doctor", "--nope", "x"]);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("Unknown flag --nope");
  });
});
