import { createServer } from "node:http";
import type { IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, describe, expect, it } from "vitest";
import { httpMailboxTransport, cloudflareTransport } from "../src/mail/index.ts";
import type { MailMessage } from "../src/mail/index.ts";
import { decodeWords, parse } from "./helpers/mail-parse.ts";

const message: MailMessage = {
  from: { address: "shop@example.org", name: "Shop" }, to: "Anna@Example.com", subject: "Grüße", text: "t", html: "<p>h</p>",
  headers: { "X-Order": "7" },
};

describe("cloudflareTransport", () => {
  it("passes the Email Service shape and returns the messageId", async () => {
    const seen: unknown[] = [];
    const transport = cloudflareTransport({ send: async (m) => { seen.push(m); return { messageId: "cf-1" }; } });
    expect(await transport.send(message)).toEqual({ messageId: "cf-1" });
    expect(seen[0]).toEqual({ from: { email: "shop@example.org", name: "Shop" }, to: "Anna@Example.com", subject: "Grüße",
      text: "t", html: "<p>h</p>", headers: { "X-Order": "7" } });
  });
  it("maps quota and other failures to KitErrors", async () => {
    const quota = cloudflareTransport({ send: async () => { throw Object.assign(new Error("account daily sending quota exceeded"), { code: "E_DAILY_LIMIT_EXCEEDED" }); } });
    await expect(quota.send(message)).rejects.toMatchObject({ code: "mail_quota_exceeded" });
    const other = cloudflareTransport({ send: async () => { throw new Error("down"); } });
    await expect(other.send(message)).rejects.toMatchObject({ code: "mail_send_failed" });
  });
});

interface Seen { method?: string; url?: string; auth?: string; type?: string; body: string }

const readBody = async (req: IncomingMessage): Promise<string> => {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
};

describe("httpMailboxTransport against a local HTTP server", () => {
  const seen: Seen[] = [];
  const server = createServer(async (req, res) => {
    seen.push({ method: req.method, url: req.url, auth: req.headers.authorization, type: req.headers["content-type"], body: await readBody(req) });
    const missing = req.url?.includes("/ghost/") === true;
    res.writeHead(missing ? 404 : req.url?.includes("/broken/") === true ? 500 : 201, { "content-type": "application/json" });
    res.end(JSON.stringify(missing ? { error: "mailbox_not_found" } : { uid: 1 }));
  });
  const ready = new Promise<string>((resolve) => server.listen(0, "127.0.0.1", () =>
    resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`)));
  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  it("appends the raw message to the lower-case local part's INBOX", async () => {
    const transport = httpMailboxTransport({ baseUrl: await ready, serviceToken: "tok", uuid: () => "fixed-uuid",
      domains: ["example.com"],
      now: () => Date.UTC(2026, 11, 16, 19, 44, 6) });
    expect(await transport.send(message)).toEqual({ messageId: "<fixed-uuid@example.org>" });
    const hit = seen.at(-1);
    expect(hit).toMatchObject({ method: "POST", url: "/v1/mailboxes/anna/folders/INBOX/messages", auth: "Bearer tok", type: "message/rfc822" });
    const parsed = parse(hit?.body ?? "");
    expect(parsed.headers.get("message-id")).toBe("<fixed-uuid@example.org>");
    expect(parsed.headers.get("x-order")).toBe("7");
    expect(parsed.parts.get("text/html")).toBe("<p>h</p>");
  });
  it("maps 404 mailbox_not_found and other errors", async () => {
    const transport = httpMailboxTransport({ baseUrl: await ready, serviceToken: "tok" });
    await expect(transport.send({ ...message, to: "ghost@example.org" })).rejects.toMatchObject({ code: "mail_unknown_mailbox", status: 404 });
    await expect(transport.send({ ...message, to: "broken@example.org" })).rejects.toMatchObject({ code: "mail_send_failed" });
  });
});

const loadMailboxEnv = (): { url: string; token: string; to: string } | undefined => {
  const url = process.env["MAILBOX_API_URL"];
  const token = process.env["MAILBOX_API_TOKEN"];
  const to = process.env["MAILBOX_TEST_ADDRESS"];
  return url && token && to ? { url, token, to } : undefined;
};

describe("httpMailboxTransport live", () => {
  const env = loadMailboxEnv();
  if (env === undefined) console.warn("SKIP mailbox live test: MAILBOX_API_URL / MAILBOX_API_TOKEN / MAILBOX_TEST_ADDRESS not set.");
  it.skipIf(env === undefined)("delivers to the test mailbox and reads the identical raw message back", async () => {
    const { url, token, to } = env as { url: string; token: string; to: string };
    const marker = `shopkit-test-${crypto.randomUUID()}`;
    const transport = httpMailboxTransport({ baseUrl: url, serviceToken: token, domains: [to.split("@")[1] ?? ""] });
    const sent = await transport.send({ ...message, to, subject: `Grüße ${marker}`,
      text: `Hallo ${marker}`, html: `<p>Hallo ${marker}</p>` });
    const headers = { authorization: `Bearer ${token}` };
    const base = `${url.replace(/\/$/, "")}/v1/mailboxes/${to.split("@")[0]}/folders/INBOX/messages`;
    const list = await (await fetch(`${base}?limit=2000`, { headers })).json() as
      { messages: { uid: number; envelope: { message_id: string } }[] };
    const found = list.messages.find((m) => m.envelope.message_id === sent.messageId);
    expect(found).toBeDefined();
    const raw = await (await fetch(`${base}/${found?.uid}/raw`, { headers })).text();
    const parsed = parse(raw);
    expect(decodeWords(parsed.headers.get("subject") ?? "")).toBe(`Grüße ${marker}`);
    expect(parsed.parts.get("text/plain")).toBe(`Hallo ${marker}`);
    const removed = await fetch(`${base}/${found?.uid}`, { method: "DELETE", headers });
    expect(removed.status).toBe(200);
  });
});
