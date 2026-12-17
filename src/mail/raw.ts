import { fail } from "../errors/index.ts";
import { isValidEmail } from "./address.ts";
import { base64Body, encodeHeaderText, foldHeader, formatMailbox, isAscii } from "./encode.ts";

const CRLF = "\r\n";
const HEADER_NAME = /^[A-Za-z][A-Za-z0-9-]*$/;
/** Headers the builder writes itself or that add receivers and senders: not allowed as extra headers. */
const OWN_HEADERS = new Set(["from", "to", "subject", "date", "message-id", "mime-version", "content-type",
  "content-transfer-encoding", "cc", "bcc", "sender", "return-path"]);

export interface MailMessage {
  readonly from: { readonly address: string; readonly name?: string };
  readonly to: string;
  readonly subject: string;
  readonly text: string;
  readonly html: string;
  /** Extra headers, for example List-Unsubscribe. Values must be ASCII without line breaks. */
  readonly headers?: Readonly<Record<string, string>>;
}

export interface RawMessageInput extends MailMessage {
  /** Full Message-ID including the angle brackets, e.g. `<abc@example.org>`. */
  readonly messageId: string;
  readonly date: Date;
  /** MIME boundary, unique per message; must not occur in the encoded parts. */
  readonly boundary: string;
}

const reject = (message: string, fix: string): never => fail({ code: "mail_header_invalid", message, fix });

const assertNoBreak = (label: string, value: string): void => {
  if (/[\r\n\0]/.test(value)) reject(`${label} must not contain a line break.`, "Remove CR/LF characters from the value.");
};

const extraHeaderLines = (headers: Readonly<Record<string, string>>): string[] =>
  Object.entries(headers).map(([name, value]) => {
    if (!HEADER_NAME.test(name)) reject(`Invalid header name '${name}'.`, "Use letters, digits and hyphens only.");
    if (OWN_HEADERS.has(name.toLowerCase())) reject(`Header '${name}' is set by the builder.`, "Remove it from headers.");
    assertNoBreak(`Header '${name}'`, value);
    if (!isAscii(value)) reject(`Header '${name}' must be ASCII.`, "Percent-encode URLs; keep other values ASCII.");
    return foldHeader(`${name}: ${value}`);
  });

const part = (boundary: string, type: string, body: string): string[] => [
  `--${boundary}`, `Content-Type: ${type}; charset=UTF-8`, "Content-Transfer-Encoding: base64", "", base64Body(body),
];

/** RFC 5322 date, always in UTC: "Wed, 16 Dec 2026 19:44:06 +0000". */
export const formatRfc5322Date = (date: Date): string => date.toUTCString().replace("GMT", "+0000");

/** Refuses line breaks in address and subject fields, bad addresses and extra headers that are not allowed. */
export const assertMailMessage = (message: MailMessage): void => {
  for (const [label, value] of [["From", message.from.address], ["To", message.to], ["Subject", message.subject],
    ["From name", message.from.name ?? ""]] as const) {
    assertNoBreak(label, value);
  }
  for (const [label, value] of [["From", message.from.address], ["To", message.to]] as const) {
    if (!isValidEmail(value)) reject(`${label} '${value}' is not a plain email address.`, "Pass one address like a@b.org.");
  }
  extraHeaderLines(message.headers ?? {});
};

/**
 * Builds a complete RFC 822 / MIME message: multipart/alternative with a text/plain and a text/html part, both
 * UTF-8 and base64 encoded, CRLF line endings, non-ASCII subject and display name as RFC 2047 encoded words.
 * Pure: the caller passes Message-ID, date and boundary, so the output is reproducible. Header injection safe:
 * line breaks in any header value, invalid addresses or foreign header names throw `mail_header_invalid`.
 */
export const buildRawMessage = (input: RawMessageInput): string => {
  assertMailMessage(input);
  assertNoBreak("Message-ID", input.messageId);
  assertNoBreak("Boundary", input.boundary);
  return [
    `From: ${formatMailbox(input.from.address, input.from.name)}`,
    `To: ${input.to}`,
    foldHeader(`Subject: ${encodeHeaderText(input.subject)}`),
    `Date: ${formatRfc5322Date(input.date)}`,
    `Message-ID: ${input.messageId}`,
    "MIME-Version: 1.0",
    ...extraHeaderLines(input.headers ?? {}),
    `Content-Type: multipart/alternative; boundary="${input.boundary}"`,
    "",
    ...part(input.boundary, "text/plain", input.text),
    ...part(input.boundary, "text/html", input.html),
    `--${input.boundary}--`,
    "",
  ].join(CRLF);
};
