import { describe, expect, it } from "vitest";
import { signWebhook } from "../src/franzpay/index.ts";
import type { FranzPayEvent } from "../src/franzpay/index.ts";
import { franzpayWebhookHandler } from "../src/http/index.ts";

describe("franzpayWebhookHandler", () => {
  const secret = "whsec_test_secret_for_unit_tests";
  const NOW = 1_800_000_000_000;
  const event: FranzPayEvent = { id: "evt_1", type: "payment.succeeded", created: NOW / 1000, data: { object: { id: "pay_1" } } };
  const body = JSON.stringify(event);

  const delivery = async (overrides: { body?: string; signature?: string | null; method?: string } = {}): Promise<Request> => {
    const payload = overrides.body ?? body;
    const signature = overrides.signature === undefined ? await signWebhook(secret, body, NOW / 1000) : overrides.signature;
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (signature !== null) headers["FranzPay-Signature"] = signature;
    const method = overrides.method ?? "POST";
    return new Request("https://shop.example.com/webhooks/franzpay", { method, headers, body: method === "GET" ? null : payload });
  };

  const make = (seen: FranzPayEvent[]): ((request: Request) => Promise<Response>) =>
    franzpayWebhookHandler({ secret, now: () => NOW, onEvent: (received) => { seen.push(received); } });

  it("verifies a really signed body, calls onEvent once and answers 200", async () => {
    const seen: FranzPayEvent[] = [];
    const response = await make(seen)(await delivery());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ received: true });
    expect(seen).toEqual([event]);
  });

  it("400 for a missing signature, a wrong secret and a tampered body, onEvent never runs", async () => {
    const seen: FranzPayEvent[] = [];
    const handler = make(seen);
    const missing = await handler(await delivery({ signature: null }));
    expect(missing.status).toBe(400);
    expect((await missing.json()).error.code).toBe("webhook_signature_missing");
    const wrongSecret = await handler(await delivery({ signature: await signWebhook("whsec_other", body, NOW / 1000) }));
    expect((await wrongSecret.json()).error.code).toBe("webhook_signature_invalid");
    const tampered = await handler(await delivery({ body: body.replace("pay_1", "pay_2") }));
    expect(tampered.status).toBe(400);
    expect(seen).toEqual([]);
  });

  it("400 for a stale timestamp", async () => {
    const stale = await signWebhook(secret, body, NOW / 1000 - 3600);
    const response = await make([])(await delivery({ signature: stale }));
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("webhook_too_old");
  });

  it("405 for GET", async () => {
    expect((await make([])(await delivery({ method: "GET" }))).status).toBe(405);
  });

  it("413 for an oversized body", async () => {
    const handler = franzpayWebhookHandler({ secret, now: () => NOW, onEvent: () => undefined, maxBytes: 10 });
    expect((await handler(await delivery())).status).toBe(413);
  });

  it("answers an error status when onEvent throws, so the delivery is retried", async () => {
    const handler = franzpayWebhookHandler({ secret, now: () => NOW, onEvent: () => { throw new Error("db down"); } });
    const response = await handler(await delivery());
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("db down");
  });

  it("awaits an async onEvent", async () => {
    const seen: string[] = [];
    const handler = franzpayWebhookHandler({ secret, now: () => NOW, onEvent: async (received) => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      seen.push(received.id);
    } });
    expect((await handler(await delivery())).status).toBe(200);
    expect(seen).toEqual(["evt_1"]);
  });
});
