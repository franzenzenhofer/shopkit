import { describe, expect, it } from "vitest";
import {
  clearCookie, createMagicLinkToken, decideRateLimit, decodeRateState, deriveCsrfToken, encodeRateState,
  magicLinkUrl, parseCookies, readCookie, serializeCookie, signValue, verifyCsrfToken, verifyMagicLinkToken,
  verifyValue,
} from "../src/auth/index.ts";
import { hmacSha256Hex } from "../src/crypto/index.ts";
import type { RateState } from "../src/auth/index.ts";

const SECRET = "test-secret";
const NOW = 1_800_000_000;

const codeOf = async (run: () => unknown): Promise<string> => {
  try { await run(); } catch (error) { return (error as { code?: string }).code ?? "other"; }
  return "none";
};

describe("hardening", () => {
  it("verifyValue accepts only the canonical expiry text", async () => {
    const [body, , sig] = (await signValue(SECRET, "hi", 2000)).split(".");
    expect(await verifyValue(SECRET, `${body}.2e3.${sig}`, 1)).toEqual({ ok: false, reason: "malformed" });
    expect(await verifyValue(SECRET, `${body}. 2000.${sig}`, 1)).toEqual({ ok: false, reason: "malformed" });
  });
  it("parseCookies keeps cookies named like Object.prototype members", () => {
    expect(parseCookies("constructor=1; toString=2; a=3")).toMatchObject({ constructor: "1", toString: "2", a: "3" });
    expect(readCookie("constructor=1", "constructor")).toBe("1");
  });
  it("serializeCookie rejects a non-finite Max-Age and SameSite=None without Secure", () => {
    expect(() => serializeCookie("a", "b", { maxAgeSec: Number.NaN })).toThrow(expect.objectContaining({ code: "cookie_invalid" }));
    expect(() => serializeCookie("a", "b", { maxAgeSec: 5, sameSite: "None", secure: false }))
      .toThrow(expect.objectContaining({ code: "cookie_invalid" }));
  });
  it("verifyCsrfToken returns false (never throws) for a missing token", async () => {
    expect(await verifyCsrfToken(SECRET, "s1", undefined as unknown as string)).toBe(false);
    expect(await verifyCsrfToken(SECRET, "s1", null as unknown as string)).toBe(false);
  });
  it("csrf needs a non-empty secret and session id", async () => {
    expect(await codeOf(() => deriveCsrfToken(SECRET, ""))).toBe("csrf_bad_input");
    expect(await codeOf(() => deriveCsrfToken("", "s1"))).toBe("csrf_bad_input");
  });
  it("signing with an empty secret is a KitError, not a raw DataError", async () => {
    expect(await codeOf(() => signValue("", "x", NOW))).toBe("crypto_empty_secret");
  });
  it("rate limit rejects a window of 0 and stored states with a negative count", () => {
    expect(() => decideRateLimit({ start: 5, count: 99 }, 5, { limit: 3, windowSec: 0 }))
      .toThrow(expect.objectContaining({ code: "rate_limit_bad_rule" }));
    expect(decodeRateState('{"start":0,"count":-100}')).toBeUndefined();
    expect(decodeRateState('{"start":-1,"count":1}')).toBeUndefined();
  });
});

describe("signValue / verifyValue", () => {
  it("round-trips a payload", async () => {
    const token = await signValue(SECRET, "user:42 Grüße", NOW + 60);
    expect(await verifyValue(SECRET, token, NOW)).toEqual({ ok: true, payload: "user:42 Grüße", expires: NOW + 60 });
  });
  it("signature is the HMAC of body.expires", async () => {
    const token = await signValue(SECRET, "x", NOW + 60);
    const [body, expires, sig] = token.split(".");
    expect(sig).toBe(await hmacSha256Hex(SECRET, `${body}.${expires}`));
  });
  it("refuses expired, tampered, wrong-secret and malformed values", async () => {
    const token = await signValue(SECRET, "a", NOW + 60);
    expect(await verifyValue(SECRET, token, NOW + 60)).toEqual({ ok: false, reason: "expired" });
    const [body, , sig] = token.split(".");
    expect(await verifyValue(SECRET, `${body}.${NOW + 9999}.${sig}`, NOW)).toEqual({ ok: false, reason: "bad_signature" });
    expect(await verifyValue("other", token, NOW)).toEqual({ ok: false, reason: "bad_signature" });
    expect(await verifyValue(SECRET, "nope", NOW)).toEqual({ ok: false, reason: "malformed" });
    expect(await verifyValue(SECRET, "a.b.c", NOW)).toEqual({ ok: false, reason: "malformed" });
  });
});

describe("magic link", () => {
  it("creates a verifiable token with subject and a unique id", async () => {
    const a = await createMagicLinkToken({ secret: SECRET, subject: "a@example.org", expires: NOW + 900 });
    const b = await createMagicLinkToken({ secret: SECRET, subject: "a@example.org", expires: NOW + 900 });
    expect(a).not.toBe(b);
    const result = await verifyMagicLinkToken(SECRET, a, NOW);
    expect(result).toMatchObject({ ok: true, subject: "a@example.org", expires: NOW + 900 });
  });
  it("uses a fixed id when given and rejects expired or foreign tokens", async () => {
    const t = await createMagicLinkToken({ secret: SECRET, subject: "s", expires: NOW + 10, id: "fixed" });
    expect(await verifyMagicLinkToken(SECRET, t, NOW)).toMatchObject({ ok: true, id: "fixed" });
    expect(await verifyMagicLinkToken(SECRET, t, NOW + 11)).toEqual({ ok: false, reason: "expired" });
    expect(await verifyMagicLinkToken("x", t, NOW)).toEqual({ ok: false, reason: "bad_signature" });
  });
  it("rejects a validly signed token that is not a magic link payload", async () => {
    const t = await signValue(SECRET, "plain text", NOW + 10, "magic-link");
    expect(await verifyMagicLinkToken(SECRET, t, NOW)).toEqual({ ok: false, reason: "malformed" });
    const j = await signValue(SECRET, '{"s":1}', NOW + 10, "magic-link");
    expect(await verifyMagicLinkToken(SECRET, j, NOW)).toEqual({ ok: false, reason: "malformed" });
  });
  it("builds the link URL", () => {
    expect(magicLinkUrl("https://shop.example/", "/login/verify", "a.b c")).toBe("https://shop.example/login/verify?token=a.b%20c");
  });
});

describe("cookies", () => {
  it("serialises with secure defaults", () => {
    expect(serializeCookie("sid", "abc", { maxAgeSec: 3600 }))
      .toBe("sid=abc; Path=/; Max-Age=3600; SameSite=Lax; HttpOnly; Secure");
  });
  it("honours overrides", () => {
    expect(serializeCookie("sid", "abc", { maxAgeSec: 5, path: "/app", domain: "example.org", sameSite: "Strict", httpOnly: false, secure: false }))
      .toBe("sid=abc; Path=/app; Domain=example.org; Max-Age=5; SameSite=Strict");
  });
  it("refuses values that could inject attributes", () => {
    expect(() => serializeCookie("sid", "a; Path=/x", { maxAgeSec: 1 })).toThrow(/not allowed/);
    expect(() => serializeCookie("s id", "a", { maxAgeSec: 1 })).toThrow();
    expect(() => serializeCookie("sid", "a", { maxAgeSec: 1, path: "/x\r\nSet-Cookie: y=1" })).toThrow();
  });
  it("clears a cookie", () => {
    expect(clearCookie("sid")).toBe("sid=; Path=/; Max-Age=0; SameSite=Lax; HttpOnly; Secure");
  });
  it("parses a Cookie header", () => {
    const header = "a=1; sid=abc=def; b=2; a=9";
    expect(parseCookies(header)).toEqual({ a: "1", sid: "abc=def", b: "2" });
    expect(readCookie(header, "sid")).toBe("abc=def");
    expect(readCookie(header, "missing")).toBeUndefined();
    expect(readCookie(null, "a")).toBeUndefined();
    expect(readCookie("constructor=1", "toString")).toBeUndefined();
  });
});

describe("decideRateLimit", () => {
  const rule = { limit: 3, windowSec: 60 };
  it("allows up to the limit, then refuses with retryAfter, then opens a new window", () => {
    let state: RateState | undefined;
    for (let i = 0; i < 3; i += 1) {
      const d = decideRateLimit(state, NOW + i, rule);
      expect(d.allowed).toBe(true);
      state = d.state;
    }
    expect(state).toEqual({ start: NOW, count: 3 });
    const refused = decideRateLimit(state, NOW + 10, rule);
    expect(refused).toEqual({ allowed: false, state, retryAfterSec: 50 });
    const reopened = decideRateLimit(state, NOW + 60, rule);
    expect(reopened).toEqual({ allowed: true, state: { start: NOW + 60, count: 1 }, retryAfterSec: 0 });
  });
  it("refuses everything for limit 0", () => {
    expect(decideRateLimit(undefined, NOW, { limit: 0, windowSec: 60 }).allowed).toBe(false);
  });
  it("encodes and decodes state", () => {
    const s = { start: NOW, count: 2 };
    expect(decodeRateState(encodeRateState(s))).toEqual(s);
    expect(decodeRateState(undefined)).toBeUndefined();
    expect(decodeRateState("garbage")).toBeUndefined();
    expect(decodeRateState('{"start":1.5,"count":1}')).toBeUndefined();
  });
});

describe("CSRF", () => {
  it("derives a stable token per session and verifies it", async () => {
    const t = await deriveCsrfToken(SECRET, "session-1");
    expect(t).toBe(await hmacSha256Hex(SECRET, "csrf:session-1"));
    expect(await verifyCsrfToken(SECRET, "session-1", t)).toBe(true);
    expect(await verifyCsrfToken(SECRET, "session-2", t)).toBe(false);
    expect(await verifyCsrfToken("other", "session-1", t)).toBe(false);
    expect(await verifyCsrfToken(SECRET, "session-1", "")).toBe(false);
  });
});
