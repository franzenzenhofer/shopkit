import { describe, expect, it } from "vitest";
import { fail, isKitError } from "../src/errors/index.ts";
import {
  cors, errorResponse, idempotencyKeyOf, json, pageParams, preflight, readJson,
} from "../src/http/index.ts";

const SCHEMA = {
  type: "object", additionalProperties: false, required: ["email", "qty"],
  properties: { email: { type: "string", minLength: 3 }, qty: { type: "integer", minimum: 1 } },
};

const post = (body: BodyInit | null, headers: Record<string, string> = { "content-type": "application/json" }): Request =>
  new Request("https://shop.example.com/api", { method: "POST", headers, body });

const kitError = async (promise: Promise<unknown>): Promise<{ code: string; status: number; details: unknown }> => {
  try {
    await promise;
  } catch (error) {
    if (isKitError(error)) return { code: error.code, status: error.status, details: error.details };
    throw error;
  }
  throw new Error("expected a KitError");
};

describe("readJson", () => {
  it("returns the validated body", async () => {
    const body = await readJson<{ email: string; qty: number }>(post(JSON.stringify({ email: "a@example.com", qty: 2 })), SCHEMA);
    expect(body).toEqual({ email: "a@example.com", qty: 2 });
  });

  it("accepts charset parameters and +json types", async () => {
    const request = post('{"email":"a@example.com","qty":1}', { "content-type": "application/vnd.shop+json; charset=utf-8" });
    expect((await readJson<{ qty: number }>(request, SCHEMA)).qty).toBe(1);
  });

  it("415 for a wrong or missing content-type", async () => {
    expect((await kitError(readJson(post("{}", { "content-type": "text/plain" }), SCHEMA))).status).toBe(415);
    expect((await kitError(readJson(post("{}", {}), SCHEMA))).code).toBe("http_unsupported_media_type");
  });

  it("413 when the declared length is too large", async () => {
    const request = post("x".repeat(50), { "content-type": "application/json", "content-length": "50" });
    expect(await kitError(readJson(request, SCHEMA, { maxBytes: 10 }))).toMatchObject({ status: 413, code: "http_body_too_large" });
  });

  it("413 when a streamed body without content-length grows too large", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"email":"'));
        controller.enqueue(new TextEncoder().encode("a".repeat(100)));
        controller.close();
      },
    });
    const request = new Request("https://shop.example.com/api", {
      method: "POST", headers: { "content-type": "application/json" }, body: stream, duplex: "half",
    } as RequestInit);
    expect((await kitError(readJson(request, SCHEMA, { maxBytes: 50 }))).status).toBe(413);
  });

  it("400 for broken JSON and for an empty body", async () => {
    expect(await kitError(readJson(post("{nope"), SCHEMA))).toMatchObject({ status: 400, code: "http_invalid_json" });
    expect((await kitError(readJson(post(""), SCHEMA))).code).toBe("http_invalid_json");
  });

  it("400 with every schema issue under body.*", async () => {
    const result = await kitError(readJson(post(JSON.stringify({ qty: 0, extra: true })), SCHEMA));
    expect(result).toMatchObject({ status: 400, code: "http_invalid_body" });
    expect(result.details).toEqual({ issues: [
      "body.email: required", "body.extra: unknown property", "body.qty: must be at least 1",
    ] });
  });

  it("500 when the developer passes an unsupported schema keyword", async () => {
    const result = await kitError(readJson(post("{}"), { type: "object", oneOf: [] }));
    expect(result).toMatchObject({ status: 500, code: "http_schema_unsupported" });
  });
});

describe("json and errorResponse", () => {
  it("json sets status, content-type and merges headers", async () => {
    const response = json({ ok: true }, { status: 201, headers: { "x-test": "1" } });
    expect(response.status).toBe(201);
    expect(response.headers.get("content-type")).toBe("application/json; charset=utf-8");
    expect(response.headers.get("x-test")).toBe("1");
    expect(await response.json()).toEqual({ ok: true });
  });

  it("KitError keeps status and toJSON", async () => {
    let caught: unknown;
    try {
      fail({ code: "out_of_stock", status: 409, message: "No stock.", fix: "Pick another item.", details: { sku: "A" } });
    } catch (error) {
      caught = error;
    }
    const response = errorResponse(caught);
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: { code: "out_of_stock", message: "No stock.", fix: "Pick another item.", details: { sku: "A" } } });
  });

  it("unknown errors become a generic 500 without leaking the message", async () => {
    const response = errorResponse(new Error("password=hunter2 in SQL"));
    expect(response.status).toBe(500);
    const text = await response.text();
    expect(text).not.toContain("hunter2");
    expect(JSON.parse(text).error.code).toBe("internal_error");
  });
});

describe("cors and preflight", () => {
  const from = (origin: string): Request => new Request("https://shop.example.com/api", { headers: { origin } });

  it("echoes an allowed origin with Vary", () => {
    const response = cors(json({}), { origins: ["https://app.example.com"], request: from("https://app.example.com") });
    expect(response.headers.get("access-control-allow-origin")).toBe("https://app.example.com");
    expect(response.headers.get("vary")).toBe("Origin");
  });

  it("adds nothing for a foreign origin", () => {
    const response = cors(json({}), { origins: ["https://app.example.com"], request: from("https://evil.example.org") });
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("supports * and keeps status and body", async () => {
    const response = cors(json({ a: 1 }, { status: 202 }), { origins: "*" });
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ a: 1 });
  });

  it("works on a response with immutable headers (a real fetch-style Response.error-free redirect)", () => {
    const response = cors(Response.redirect("https://shop.example.com/x", 302), { origins: "*" });
    expect(response.status).toBe(302);
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
  });

  it("answers a preflight with 204 and the asked-for headers", () => {
    const request = new Request("https://shop.example.com/api", { method: "OPTIONS", headers: {
      origin: "https://app.example.com", "access-control-request-method": "POST", "access-control-request-headers": "x-custom",
    } });
    const response = preflight(request, { origins: ["https://app.example.com"] });
    expect(response?.status).toBe(204);
    expect(response?.headers.get("access-control-allow-origin")).toBe("https://app.example.com");
    expect(response?.headers.get("access-control-allow-headers")).toBe("x-custom");
    expect(response?.headers.get("access-control-allow-methods")).toContain("POST");
    expect(response?.headers.get("access-control-max-age")).toBe("600");
  });

  it("answers a preflight from a foreign origin without allow headers", () => {
    const request = new Request("https://shop.example.com/api", { method: "OPTIONS", headers: {
      origin: "https://evil.example.org", "access-control-request-method": "POST" } });
    const response = preflight(request, { origins: ["https://app.example.com"] });
    expect(response?.status).toBe(204);
    expect(response?.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("returns undefined for non-preflight requests", () => {
    expect(preflight(new Request("https://shop.example.com/api"), { origins: "*" })).toBeUndefined();
    expect(preflight(new Request("https://shop.example.com/api", { method: "OPTIONS" }), { origins: "*" })).toBeUndefined();
  });
});

describe("pageParams", () => {
  it("defaults, parses and clamps", () => {
    expect(pageParams("https://x.example.com/list")).toEqual({ limit: 20 });
    expect(pageParams(new URL("https://x.example.com/list?limit=5&cursor=abc"))).toEqual({ limit: 5, cursor: "abc" });
    expect(pageParams("https://x.example.com/list?limit=500", { maxLimit: 50 })).toEqual({ limit: 50 });
    expect(pageParams("https://x.example.com/list", { maxLimit: 10 })).toEqual({ limit: 10 });
    expect(pageParams("https://x.example.com/list?cursor=")).toEqual({ limit: 20 });
  });

  it("400 for junk", () => {
    for (const query of ["limit=0", "limit=-1", "limit=abc", "limit=1.5", `cursor=${"c".repeat(1025)}`]) {
      expect(() => pageParams(`https://x.example.com/list?${query}`)).toThrowError(/limit|cursor/);
    }
    try {
      pageParams("https://x.example.com/list?limit=0");
    } catch (error) {
      expect(isKitError(error) && error.status).toBe(400);
    }
  });
});

describe("idempotencyKeyOf", () => {
  const withKey = (key?: string): Request =>
    new Request("https://x.example.com", { method: "POST", headers: key === undefined ? {} : { "idempotency-key": key } });

  it("reads a valid key", () => {
    expect(idempotencyKeyOf(withKey("3f2b9c0e-aaaa-bbbb"))).toBe("3f2b9c0e-aaaa-bbbb");
  });
  it("undefined when absent unless required", () => {
    expect(idempotencyKeyOf(withKey())).toBeUndefined();
    expect(() => idempotencyKeyOf(withKey(), { required: true })).toThrowError(/required/);
  });
  it("rejects too long and unprintable keys", () => {
    expect(() => idempotencyKeyOf(withKey("k".repeat(256)))).toThrowError(/printable/);
    expect(() => idempotencyKeyOf(withKey("has space"))).toThrowError(/printable/);
  });
});
