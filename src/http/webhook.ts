import { verifyWebhook } from "../franzpay/index.ts";
import type { FranzPayEvent } from "../franzpay/index.ts";
import { readBodyText } from "./body.ts";
import { errorResponse, json } from "./response.ts";
import { fail } from "../errors/index.ts";

export const WEBHOOK_SIGNATURE_HEADER = "FranzPay-Signature";

export interface WebhookHandlerOptions {
  /** The endpoint's `whsec_...` secret. */
  readonly secret: string;
  /** Called once per verified event. If it throws, the answer is an error status so FranzPay retries the delivery. */
  readonly onEvent: (event: FranzPayEvent) => Promise<void> | void;
  /** Clock in milliseconds (default `Date.now`). */
  readonly now?: () => number;
  readonly toleranceSeconds?: number;
  /** Largest accepted body (default 1,000,000 bytes). */
  readonly maxBytes?: number;
}

/**
 * Request handler for a FranzPay webhook endpoint: POST only, signature and age checked against the raw body.
 * Answers 400 for a bad signature or body (do not retry), 405 for other methods, 200 `{ received: true }` after `onEvent`.
 */
export const franzpayWebhookHandler = (options: WebhookHandlerOptions): ((request: Request) => Promise<Response>) =>
  async (request) => {
    try {
      if (request.method !== "POST") {
        fail({ code: "http_method_not_allowed", status: 405, message: `Webhooks arrive as POST, got ${request.method}.`,
          fix: "Configure the endpoint to deliver with POST." });
      }
      const payload = await readBodyText(request, options.maxBytes === undefined ? {} : { maxBytes: options.maxBytes });
      const event = await verifyWebhook({
        payload, header: request.headers.get(WEBHOOK_SIGNATURE_HEADER), secret: options.secret,
        now: (options.now ?? Date.now)(),
        ...(options.toleranceSeconds === undefined ? {} : { toleranceSeconds: options.toleranceSeconds }),
      });
      await options.onEvent(event);
      return json({ received: true });
    } catch (error) {
      return errorResponse(error);
    }
  };
