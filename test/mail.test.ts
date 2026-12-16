import { describe, expect, it } from "vitest";
import { isKitError } from "../src/errors/index.ts";
import {
  buildRawMessage, countToday, dayKey, dayStart, DEFAULT_BACKOFF_SEC, domainOf, encodeHeaderText, escapeHtml,
  isInternal, isQuotaError, isValidEmail, listUnsubscribeHeaders, localPartOf, nextAttemptAt, nextDayStart,
  parseDomainList, planRetry, remainingToday, renderTemplate,
} from "../src/mail/index.ts";
import { baseInput, decodeWords, parse } from "./helpers/mail-parse.ts";

const VIENNA = "Europe/Vienna";
const HOUR = 3_600_000;

describe("addresses", () => {
  it("validates plain addresses only", () => {
    for (const ok of ["a@b.co", "anna.muster+shop@example.com", "x_y@sub.example.org"]) expect(isValidEmail(ok)).toBe(true);
    for (const bad of ["", "a@b", "a b@c.de", "a@b.c", "a@@b.de", "<a@b.de>", "a@b.de,c@d.de", "a@b.de\r\nBcc: x@y.de",
      "Name <a@b.de>", `${"x".repeat(250)}@b.de`]) expect(isValidEmail(bad)).toBe(false);
  });
  it("extracts domain and local part", () => {
    expect(domainOf("Anna@Example.COM")).toBe("example.com");
    expect(domainOf("nope")).toBe("");
    expect(localPartOf("Shop-Test@Example.org")).toBe("shop-test");
  });
  it("matches internal domains exactly, not subdomains", () => {
    const domains = parseDomainList(" Example.org, @shop.example ,,");
    expect(domains).toEqual(["example.org", "shop.example"]);
    expect(isInternal("a@EXAMPLE.org", domains)).toBe(true);
    expect(isInternal("a@mail.example.org", domains)).toBe(false);
    expect(isInternal("a@other.com", domains)).toBe(false);
    expect(parseDomainList(undefined)).toEqual([]);
  });
});

describe("renderTemplate", () => {
  it("replaces placeholders, with spaces and numbers", () => {
    expect(renderTemplate("Hi {{name}}, {{ n }} items", { name: "Anna", n: 3 })).toBe("Hi Anna, 3 items");
  });
  it("escapes values in html mode only", () => {
    const vars = { name: "<b>\"Tom\" & 'Jerry'</b>" };
    expect(renderTemplate("<p>{{name}}</p>", vars, { html: true }))
      .toBe("<p>&lt;b&gt;&quot;Tom&quot; &amp; &#39;Jerry&#39;&lt;/b&gt;</p>");
    expect(renderTemplate("{{name}}", vars)).toBe(vars.name);
    expect(escapeHtml("a&b")).toBe("a&amp;b");
  });
  it("throws a KitError for a missing variable, also for inherited names", () => {
    expect(() => renderTemplate("Hi {{nmae}}", { name: "x" })).toThrow(/nmae/);
    try {
      renderTemplate("{{toString}}", {});
      expect.unreachable();
    } catch (error) {
      expect(isKitError(error) && error.code).toBe("mail_template_missing_var");
    }
  });
});

describe("buildRawMessage", () => {
  const raw = buildRawMessage({ ...baseInput, headers: { "X-Order": "42" } });
  const parsed = parse(raw);
  it("uses CRLF only and ends with the closing boundary", () => {
    expect(raw.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
    expect(raw.endsWith("--=_test_boundary--\r\n")).toBe(true);
  });
  it("round-trips headers, including RFC 2047 subject and display name", () => {
    expect(parsed.headers.get("to")).toBe("anna@example.com");
    expect(decodeWords(parsed.headers.get("subject") ?? "")).toBe(baseInput.subject);
    expect(decodeWords(parsed.headers.get("from") ?? "")).toBe("Café Müller <shop@example.org>");
    expect(parsed.headers.get("date")).toBe("Wed, 16 Dec 2026 19:44:06 +0000");
    expect(parsed.headers.get("message-id")).toBe("<abc@example.org>");
    expect(parsed.headers.get("mime-version")).toBe("1.0");
    expect(parsed.headers.get("x-order")).toBe("42");
    expect(parsed.headers.get("content-type")).toContain("multipart/alternative");
  });
  it("round-trips the UTF-8 text and html parts", () => {
    expect(parsed.parts.get("text/plain")).toBe(baseInput.text);
    expect(parsed.parts.get("text/html")).toBe(baseInput.html);
  });
  it("keeps every line within 998 characters and encoded words within 75", () => {
    const long = buildRawMessage({ ...baseInput, subject: "Äö".repeat(80), text: "x".repeat(5000) });
    for (const line of long.split("\r\n")) expect(line.length).toBeLessThanOrEqual(998);
    for (const word of encodeHeaderText("Äö".repeat(80)).split(" ")) expect(word.length).toBeLessThanOrEqual(75);
  });
  it("quotes an ASCII display name", () => {
    const m = buildRawMessage({ ...baseInput, from: { address: "a@b.org", name: "Shop \"One\"" } });
    expect(parse(m).headers.get("from")).toBe("\"Shop \\\"One\\\"\" <a@b.org>");
  });
  it("blocks header injection everywhere", () => {
    const attacks: Partial<typeof baseInput>[] = [
      { subject: "Hi\r\nBcc: evil@example.org" }, { to: "a@b.de\r\nBcc: evil@example.org" },
      { from: { address: "a@b.de\nX: y" } }, { messageId: "<a@b>\r\nX: y" }, { to: "a@b.de, c@d.de" },
    ];
    for (const attack of attacks) expect(() => buildRawMessage({ ...baseInput, ...attack })).toThrow();
    expect(() => buildRawMessage({ ...baseInput, headers: { "X-A": "v\r\nBcc: e@x.de" } })).toThrow(/line break/);
    expect(() => buildRawMessage({ ...baseInput, headers: { "X A": "v" } })).toThrow(/Invalid header name/);
    expect(() => buildRawMessage({ ...baseInput, headers: { Subject: "v" } })).toThrow(/set by the builder/);
    expect(() => buildRawMessage({ ...baseInput, from: { address: "a@b.de", name: "N\r\nBcc: e@x.de" } })).toThrow();
  });
});

describe("day keys and caps (Europe/Vienna)", () => {
  it("dayKey follows the local calendar day, not UTC", () => {
    expect(dayKey(Date.UTC(2026, 11, 16, 23, 30), VIENNA)).toBe("2026-12-17");
    expect(dayKey(Date.UTC(2026, 11, 16, 22, 59), VIENNA)).toBe("2026-12-16");
    expect(dayKey(Date.UTC(2026, 5, 30, 22, 0), VIENNA)).toBe("2026-07-01");
  });
  it("spring forward 29.03.2026 is 23 hours", () => {
    const noon = Date.UTC(2026, 2, 29, 12);
    expect(dayStart(noon, VIENNA)).toBe(Date.UTC(2026, 2, 28, 23));
    expect(nextDayStart(noon, VIENNA)).toBe(Date.UTC(2026, 2, 29, 22));
    expect(nextDayStart(noon, VIENNA) - dayStart(noon, VIENNA)).toBe(23 * HOUR);
    expect(dayKey(Date.UTC(2026, 2, 29, 21, 59), VIENNA)).toBe("2026-03-29");
    expect(dayKey(Date.UTC(2026, 2, 29, 22, 0), VIENNA)).toBe("2026-03-30");
  });
  it("fall back 25.10.2026 is 25 hours", () => {
    const noon = Date.UTC(2026, 9, 25, 12);
    expect(dayStart(noon, VIENNA)).toBe(Date.UTC(2026, 9, 24, 22));
    expect(nextDayStart(noon, VIENNA)).toBe(Date.UTC(2026, 9, 25, 23));
    expect(nextDayStart(noon, VIENNA) - dayStart(noon, VIENNA)).toBe(25 * HOUR);
    expect(dayKey(Date.UTC(2026, 9, 25, 22, 30), VIENNA)).toBe("2026-10-25");
  });
  it("works in other zones and normal days", () => {
    expect(dayStart(Date.UTC(2026, 11, 16, 12), VIENNA)).toBe(Date.UTC(2026, 11, 15, 23));
    expect(dayStart(Date.UTC(2026, 11, 16, 12), "America/New_York")).toBe(Date.UTC(2026, 11, 16, 5));
    expect(dayStart(Date.UTC(2026, 11, 16, 12), "UTC")).toBe(Date.UTC(2026, 11, 16));
  });
  it("counts mails of the local day and the remaining cap", () => {
    const now = Date.UTC(2026, 9, 25, 12);
    const stamps = [Date.UTC(2026, 9, 24, 21, 59), Date.UTC(2026, 9, 24, 22), Date.UTC(2026, 9, 25, 22, 59),
      Date.UTC(2026, 9, 25, 23)];
    expect(countToday(stamps, now, VIENNA)).toBe(2);
    expect(remainingToday(2, 5)).toBe(3);
    expect(remainingToday(9, 5)).toBe(0);
  });
});

describe("retry planning", () => {
  const now = Date.UTC(2026, 11, 16, 10);
  it("recognises the Cloudflare quota error", () => {
    expect(isQuotaError("E_DAILY_LIMIT_EXCEEDED: account daily sending quota exceeded")).toBe(true);
    expect(isQuotaError("account Daily Sending Quota used")).toBe(true);
    expect(isQuotaError("connection reset")).toBe(false);
  });
  it("follows the backoff schedule and gives up at the end", () => {
    expect(DEFAULT_BACKOFF_SEC).toEqual([60, 300, 1800, 7200, 21_600]);
    expect(nextAttemptAt(now, 1)).toBe(now + 60_000);
    expect(nextAttemptAt(now, 5)).toBe(now + 21_600_000);
    expect(nextAttemptAt(now, 6)).toBeUndefined();
    expect(nextAttemptAt(now, 2, [10, 20])).toBe(now + 20_000);
  });
  it("plans retry, defer, fail", () => {
    expect(planRetry({ now, failedAttempts: 2, error: "boom" })).toEqual({ action: "retry", at: now + 300_000 });
    expect(planRetry({ now, failedAttempts: 6, error: "boom" })).toEqual({ action: "fail" });
    expect(planRetry({ now, failedAttempts: 1, error: "x", permanent: true })).toEqual({ action: "fail" });
    expect(planRetry({ now, failedAttempts: 1, error: "E_DAILY_LIMIT_EXCEEDED" }))
      .toEqual({ action: "defer", at: Date.UTC(2026, 11, 16, 23) });
    expect(planRetry({ now, failedAttempts: 1, error: "E_DAILY_LIMIT_EXCEEDED", timeZone: "UTC" }))
      .toEqual({ action: "defer", at: Date.UTC(2026, 11, 17) });
  });
});

describe("listUnsubscribeHeaders", () => {
  it("builds the RFC 2369 + 8058 pair", () => {
    expect(listUnsubscribeHeaders({ url: "https://shop.example/u/abc", mailto: "unsub@shop.example" })).toEqual({
      "List-Unsubscribe": "<https://shop.example/u/abc>, <mailto:unsub@shop.example>",
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    });
    expect(listUnsubscribeHeaders({ url: "https://shop.example/u" })["List-Unsubscribe"]).toBe("<https://shop.example/u>");
  });
  it("refuses http and dirty URLs", () => {
    expect(() => listUnsubscribeHeaders({ url: "http://shop.example/u" })).toThrow(/https/);
    expect(() => listUnsubscribeHeaders({ url: "https://shop.example/u>\r\nX: y" })).toThrow();
  });
  it("produces headers that buildRawMessage accepts", () => {
    const raw = buildRawMessage({ ...baseInput, headers: listUnsubscribeHeaders({ url: "https://shop.example/u/abc" }) });
    expect(parse(raw).headers.get("list-unsubscribe-post")).toBe("List-Unsubscribe=One-Click");
  });
});
