import { KitError, fail } from "../errors/index.ts";
import { domainOf, localPartOf } from "./address.ts";
import { buildRawMessage } from "./raw.ts";
import { isQuotaError } from "./retry.ts";

const MAX_ERROR_BODY = 200;

export interface MailMessage {
  readonly from: { readonly address: string; readonly name?: string };
  readonly to: string;
  readonly subject: string;
  readonly text: string;
  readonly html: string;
  readonly headers?: Readonly<Record<string, string>>;
}

export interface SentMail {
  readonly messageId: string;
}

/** Anything that can deliver one message. Errors are KitErrors (`mail_quota_exceeded`, `mail_unknown_mailbox`, `mail_send_failed`). */
export interface Transport {
  readonly send: (message: MailMessage) => Promise<SentMail>;
}

/** The shape of the Cloudflare Email Service Workers binding (`env.EMAIL`), as used by `send`. */
export interface CloudflareEmailBinding {
  readonly send: (message: {
    readonly from: { readonly email: string; readonly name?: string };
    readonly to: string;
    readonly subject: string;
    readonly text: string;
    readonly html: string;
    readonly headers?: Readonly<Record<string, string>>;
  }) => Promise<{ readonly messageId: string }>;
}

const errorText = (error: unknown): string => {
  const code = typeof error === "object" && error !== null && "code" in error ? `${String(error.code)}: ` : "";
  return `${code}${error instanceof Error ? error.message : String(error)}`;
};

/**
 * Transport for the Cloudflare Email Service Workers binding (https://developers.cloudflare.com/email-service/api/send-emails/workers-api/).
 * A quota refusal (E_DAILY_LIMIT_EXCEEDED) becomes `mail_quota_exceeded`, which `planRetry` defers to tomorrow.
 */
export const cloudflareTransport = (binding: CloudflareEmailBinding): Transport => ({
  send: async (message) => {
    try {
      const result = await binding.send({
        from: { email: message.from.address, ...(message.from.name === undefined ? {} : { name: message.from.name }) },
        to: message.to, subject: message.subject, text: message.text, html: message.html,
        ...(message.headers === undefined ? {} : { headers: message.headers }),
      });
      return { messageId: result.messageId };
    } catch (error) {
      const text = errorText(error);
      return fail({
        code: isQuotaError(text) ? "mail_quota_exceeded" : "mail_send_failed",
        message: `Cloudflare Email Service refused the mail: ${text}`,
        fix: isQuotaError(text) ? "Retry after the daily quota resets (see planRetry)." : "Check the binding, sender and recipient.",
        status: 502,
      });
    }
  },
});

export interface HttpMailboxTransportOptions {
  /** Mailbox API base URL, e.g. https://mail.example.org */
  readonly baseUrl: string;
  readonly serviceToken: string;
  readonly fetch?: typeof fetch;
  /** Clock for the Date header (ms). Default Date.now. */
  readonly now?: () => number;
  /** Unique id source for Message-ID and boundary. Default crypto.randomUUID. */
  readonly uuid?: () => string;
}

/**
 * Transport that APPENDs the raw message into the recipient's INBOX through an HTTP mailbox API
 * (`POST /v1/mailboxes/<localpart>/folders/INBOX/messages`, Content-Type message/rfc822, Bearer service token).
 * No Cloudflare Email Service involved, so no daily quota. Unknown mailbox -> `mail_unknown_mailbox` (permanent).
 */
export const httpMailboxTransport = (options: HttpMailboxTransportOptions): Transport => ({
  send: async (message) => {
    const doFetch = options.fetch ?? globalThis.fetch;
    const uuid = options.uuid ?? ((): string => crypto.randomUUID());
    const messageId = `<${uuid()}@${domainOf(message.from.address)}>`;
    const raw = buildRawMessage({
      ...message, messageId, date: new Date((options.now ?? Date.now)()), boundary: `=_shopkit_${uuid()}`,
    });
    const mailbox = encodeURIComponent(localPartOf(message.to));
    const response = await doFetch(`${options.baseUrl.replace(/\/$/, "")}/v1/mailboxes/${mailbox}/folders/INBOX/messages`, {
      method: "POST",
      headers: { authorization: `Bearer ${options.serviceToken}`, "content-type": "message/rfc822" },
      body: raw,
    });
    if (response.ok) return { messageId };
    const body = await response.text();
    if (response.status === 404 && body.includes("mailbox_not_found")) {
      throw new KitError({
        code: "mail_unknown_mailbox", status: 404,
        message: `The mailbox API has no mailbox '${localPartOf(message.to)}' for '${message.to}'.`,
        fix: "Create the mailbox or send this address through another transport.",
      });
    }
    return fail({
      code: "mail_send_failed", status: 502,
      message: `Mailbox API append answered ${response.status}: ${body.slice(0, MAX_ERROR_BODY)}`,
      fix: "Check baseUrl and serviceToken; retry later for 5xx answers.",
    });
  },
});
