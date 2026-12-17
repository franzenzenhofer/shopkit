/** One test per finding of the security review: logins, input checks, personal data, mail, search, command line. */
import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { appendEnv } from "../cli/envfile.ts";
import { assertSupportedSchema, validateAgainstSchema } from "../src/ai/index.ts";
import { needsApproval, requestApproval } from "../src/approvals/index.ts";
import { clearCookie, createMagicLinkToken, decideRateLimit, signValue, verifyMagicLinkToken, verifyValue } from "../src/auth/index.ts";
import { fail } from "../src/errors/index.ts";
import { cors, errorResponse, json, preflight } from "../src/http/index.ts";
import { createTranslator } from "../src/i18n/index.ts";
import { claimDecision, newJob, transition } from "../src/jobs/index.ts";
import { buildRawMessage, cloudflareTransport, httpMailboxTransport } from "../src/mail/index.ts";
import { anonymiseEmail, anonymiseRecord, exportBundle, hashPrefix, planAnonymisation } from "../src/privacy/index.ts";
import { searchProducts } from "../src/search/index.ts";
import { robotsTxt } from "../src/seo/index.ts";

const SECRET = "s".repeat(32);
const NOW = 1_797_520_000;
const code = (value: string) => expect.objectContaining({ code: value });

describe("signed values and login links", () => {
  it("a broken clock never accepts an expired value", async () => {
    const old = await signValue(SECRET, "user:1", NOW - 1);
    for (const now of [Number.NaN, undefined as unknown as number, NOW * 1000]) {
      await expect(verifyValue(SECRET, old, now)).rejects.toMatchObject({ code: "time_invalid" });
    }
    expect(() => decideRateLimit(undefined, NOW * 1000, { limit: 5, windowSec: 60 })).toThrow(code("time_invalid"));
  });
  it("an end time in milliseconds or not a number is refused when signing", async () => {
    await expect(createMagicLinkToken({ secret: SECRET, subject: "a", expires: NOW * 1000 })).rejects.toMatchObject({ code: "time_invalid" });
    await expect(signValue(SECRET, "a", Number.NaN)).rejects.toMatchObject({ code: "time_invalid" });
  });
  it("a value signed for one purpose is refused for every other one", async () => {
    const link = await createMagicLinkToken({ secret: SECRET, subject: "user:1", expires: NOW + 900 });
    expect((await verifyMagicLinkToken(SECRET, link, NOW)).ok).toBe(true);
    for (const purpose of [undefined, "session"]) {
      expect(await verifyValue(SECRET, link, NOW, purpose)).toEqual({ ok: false, reason: "bad_signature" });
    }
    const session = await signValue(SECRET, "user:1", NOW + 900, "session");
    expect((await verifyValue(SECRET, session, NOW, "session")).ok).toBe(true);
    expect((await verifyValue(SECRET, session, NOW)).ok).toBe(false);
  });
  it("logout can name the cookie's domain", () => {
    expect(clearCookie("sid", "/", "shop.example")).toContain("Domain=shop.example; Max-Age=0");
  });
});

describe("answers to visitors", () => {
  const caught = (init: Parameters<typeof fail>[0]): unknown => {
    try { return fail(init); } catch (error) { return error; }
  };
  it("hides service errors, reports them, and keeps errors about the visitor's own input", async () => {
    const logged: unknown[] = [];
    const inner = caught({ code: "franzpay_auth", status: 401, internal: true, message: "key sk_x is wrong", fix: "db01" });
    const answer = errorResponse(inner, { report: (error) => logged.push(error) });
    expect(answer.status).toBe(500);
    expect(await answer.text()).not.toMatch(/sk_x|db01/);
    expect(logged).toEqual([inner]);
    expect(await errorResponse(caught({ code: "x", status: 503, message: "secret host", fix: "f" })).text()).not.toContain("secret host");
    expect(await errorResponse(caught({ code: "out_of_stock", status: 409, message: "Only 2 left.", fix: "f" })).text()).toContain("Only 2 left.");
  });
  it("cors keeps Vary and sends Vary: Origin for every origin", () => {
    const from = (origin: string) => new Request("https://shop.example", { headers: { origin } });
    const own = json({}, { headers: { vary: "Cookie" } });
    const origins = ["https://a.example"];
    expect(cors(own, { origins, request: from("https://a.example") }).headers.get("vary")).toBe("Cookie, Origin");
    expect(cors(own, { origins, request: from("https://b.example") }).headers.get("vary")).toBe("Cookie, Origin");
    const ask = new Request("https://shop.example", { method: "OPTIONS",
      headers: { origin: "https://b.example", "access-control-request-method": "PUT" } });
    expect(preflight(ask, { origins })?.headers.get("vary")).toBe("Origin");
  });
});

describe("input checks", () => {
  const closed = { type: "object", properties: {}, additionalProperties: false };
  it("inherited names are neither allowed nor given", () => {
    const value: unknown = JSON.parse('{"constructor":1,"__proto__":{"isAdmin":true}}');
    expect(validateAgainstSchema(closed, value)).toHaveLength(2);
    expect(validateAgainstSchema({ type: "object" }, value)).toEqual(["arguments.__proto__: unknown property"]);
    expect(validateAgainstSchema({ type: "object", required: ["toString"] }, {})).toEqual(["arguments.toString: required"]);
    expect(() => assertSupportedSchema({ type: "object", additionalProperties: { type: "string" } })).toThrow(code("schema_unsupported"));
  });
  it("a translation variable is one you passed", () => {
    const t = createTranslator({ locale: "en", fallback: "en", messages: { en: { hi: "{constructor}" } } });
    expect(() => t("hi", {})).toThrow(code("i18n_missing_variable"));
  });
  it("robots.txt takes one crawler name", () => {
    expect(() => robotsTxt({ userAgent: "*\nDisallow: /" })).toThrow(code("seo_robots_agent"));
  });
  it("a very long search text is refused and long words are cheap", () => {
    const items = [{ name: "green teapot" }];
    expect(() => searchProducts(items, "x".repeat(201), { fields: ["name"] })).toThrow(code("search_query_too_long"));
    expect(searchProducts(items, "teapto", { fields: ["name"] })).toHaveLength(1);
  });
});

describe("approvals and jobs", () => {
  const policy = { maxAmount: 100, maxRecipients: 50, alwaysKinds: [], perKind: { gift: { maxAmount: 10 } } };
  it("what cannot be judged needs a person", () => {
    for (const action of [{ kind: "refund" }, { kind: "refund", amount: Number.NaN }, { kind: "refund", amount: -5 },
      { kind: "constructor", amount: 999 }, { kind: "gift", recipients: 1 }]) {
      expect(needsApproval(policy, action)).toBe(true);
    }
    expect(needsApproval(policy, { kind: "refund", amount: 100 })).toBe(false);
    expect(() => requestApproval(NOW, Number.NaN)).toThrow(code("approvals.bad_ttl"));
  });
  it("a job that crashes its worker every time ends", () => {
    let job = newJob(NOW);
    let now = NOW;
    for (let turn = 0; turn < 20 && claimDecision(job, now).claimable; turn += 1) {
      job = transition(job, { type: "claim", leaseSeconds: 60 }, now);
      now += 61;
    }
    expect(claimDecision(job, now).reason).toBe("attempts_used");
    expect(transition(job, { type: "fail" }, now)).toMatchObject({ status: "dead", attempts: 5 });
    expect(() => transition(newJob(NOW), { type: "claim", leaseSeconds: Number.NaN }, NOW)).toThrow(code("jobs.bad_lease"));
  });
});

describe("personal data", () => {
  const plan = planAnonymisation({ personal: { email: "email", "address.name": "label" }, keep: [] }, "x");
  it("replaces nested fields and stops at one the plan forgot", () => {
    expect(anonymiseRecord({ email: "a@b.at", address: { name: "Ana", zip: "1" } }, plan))
      .toEqual({ email: "deleted-x@deleted.invalid", address: { name: "deleted customer x", zip: "1" } });
    const order = { email: "a@b.at", lines: [{ name: "Tea" }] };
    expect(() => anonymiseRecord(order, plan)).toThrow(code("privacy.field_missed"));
    expect(anonymiseRecord(order, plan, ["lines.name"])).toMatchObject({ lines: [{ name: "Tea" }] });
    expect(() => anonymiseRecord({ Email: "a@b.at" }, plan)).toThrow(code("privacy.field_missed"));
    expect(() => anonymiseRecord({ address: new Map([["name", "Ana"]]) }, plan)).toThrow(code("privacy.not_plain"));
  });
  it("with a secret the code cannot be checked by guessing the address", async () => {
    expect(await hashPrefix("a@b.at", SECRET)).not.toBe(await hashPrefix("a@b.at"));
    expect(await anonymiseEmail("A@b.at ", SECRET)).toBe(await anonymiseEmail("a@b.at", SECRET));
  });
  it("an export drops excluded fields at every depth", () => {
    const bundle = exportBundle({ s: [{ user: { Password_Hash: "h", id: 1 }, list: [{ password_hash: "h" }] }] },
      { subject: {}, generatedAt: 1, exclude: ["password_hash"] });
    expect(bundle.sections["s"]?.records).toEqual([{ user: { id: 1 }, list: [{}] }]);
  });
});

describe("mail", () => {
  const message = { from: { address: "shop@example.org" }, to: "anna@example.com", subject: "s", text: "t", html: "h" };
  it("mail for another domain never reaches the local mailbox", async () => {
    const box = httpMailboxTransport({ baseUrl: "http://127.0.0.1:1", serviceToken: "t" });
    await expect(box.send(message)).rejects.toMatchObject({ code: "mail_foreign_domain" });
    await expect(box.send({ ...message, to: "..@example.org" })).rejects.toMatchObject({ code: "mail_foreign_domain" });
  });
  it("both transports refuse line breaks and hidden receivers", async () => {
    const sent: unknown[] = [];
    const transport = cloudflareTransport({ send: async (mail) => { sent.push(mail); return { messageId: "1" }; } });
    await expect(transport.send({ ...message, subject: "a\r\nBcc: x@example.net" })).rejects.toMatchObject({ code: "mail_header_invalid" });
    await expect(transport.send({ ...message, headers: { Bcc: "x@example.net" } })).rejects.toMatchObject({ code: "mail_header_invalid" });
    expect(sent).toEqual([]);
    expect(() => buildRawMessage({ ...message, headers: { bcc: "x@example.net" }, messageId: "<a@b>", date: new Date(0), boundary: "b" }))
      .toThrow(code("mail_header_invalid"));
  });
});

describe("settings file", () => {
  const dir = mkdtempSync(join(tmpdir(), "shopkit-env-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  it("refuses a value with a line break and closes the file for others", () => {
    const file = join(dir, ".env");
    writeFileSync(file, "A=1\n");
    chmodSync(file, 0o644);
    expect(() => appendEnv(file, { KEY: "x\nEXTRA=1" })).toThrow(code("cli_bad_env_value"));
    appendEnv(file, { KEY: "x" });
    expect(readFileSync(file, "utf8")).toBe("A=1\nKEY=x\n");
    expect(statSync(file).mode & 0o777).toBe(0o600);
  });
});
