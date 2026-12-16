import { fail } from "../errors/index.ts";

export interface UnsubscribeHeaderInput {
  /** Absolute https URL of the one-click unsubscribe endpoint (it must accept POST, RFC 8058). */
  readonly url: string;
  /** Optional mailbox that unsubscribes by mail. */
  readonly mailto?: string;
}

/**
 * The List-Unsubscribe header pair of RFC 2369 + RFC 8058 (one-click). Throws `mail_unsubscribe_invalid` for a
 * non-https URL, because mail providers ignore one-click unsubscribe over plain http.
 */
export const listUnsubscribeHeaders = (input: UnsubscribeHeaderInput): Readonly<Record<string, string>> => {
  const badMailto = input.mailto !== undefined && /[\s<>,]/.test(input.mailto);
  if (!input.url.startsWith("https://") || /[\s<>]/.test(input.url) || badMailto) {
    return fail({
      code: "mail_unsubscribe_invalid",
      message: `List-Unsubscribe needs a clean https URL and a plain mailto, got '${input.url}'.`,
      fix: "Pass an absolute https:// URL without spaces or angle brackets.",
    });
  }
  const targets = [`<${input.url}>`, ...(input.mailto === undefined ? [] : [`<mailto:${input.mailto}>`])];
  return { "List-Unsubscribe": targets.join(", "), "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" };
};
