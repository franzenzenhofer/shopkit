import { randomToken } from "../crypto/index.ts";
import { signValue, verifyValue } from "./signed.ts";

const ID_BYTES = 16;
const PURPOSE = "magic-link";

export interface MagicLinkInput {
  readonly secret: string;
  /** Who the link logs in, usually an email address or user id. */
  readonly subject: string;
  /** Absolute expiry in unix seconds. */
  readonly expires: number;
  /** Optional fixed token id (tests); default is a fresh random id. */
  readonly id?: string;
}

export type MagicLinkResult =
  | { readonly ok: true; readonly subject: string; readonly id: string; readonly expires: number }
  | { readonly ok: false; readonly reason: "malformed" | "bad_signature" | "expired" };

/**
 * Creates a signed magic link token for `subject`. The token carries a random `id`. The kit is stateless, so
 * ONE-TIME USE IS THE CALLER'S JOB: after a successful verify, store `id` (until `expires`) and refuse a token
 * whose id is already stored.
 */
export const createMagicLinkToken = (input: MagicLinkInput): Promise<string> =>
  signValue(input.secret, JSON.stringify({ s: input.subject, i: input.id ?? randomToken(ID_BYTES) }), input.expires, PURPOSE);

/** Verifies signature and expiry and returns subject and token id. Does NOT know whether the id was used before. */
export const verifyMagicLinkToken = async (secret: string, token: string, now: number): Promise<MagicLinkResult> => {
  const result = await verifyValue(secret, token, now, PURPOSE);
  if (!result.ok) return result;
  try {
    const body = JSON.parse(result.payload) as { s?: unknown; i?: unknown };
    if (typeof body.s === "string" && typeof body.i === "string") {
      return { ok: true, subject: body.s, id: body.i, expires: result.expires };
    }
  } catch {
    return { ok: false, reason: "malformed" };
  }
  return { ok: false, reason: "malformed" };
};

/** The link a user clicks: origin + path with the token as query parameter `token`. */
export const magicLinkUrl = (origin: string, path: string, token: string): string =>
  `${origin.replace(/\/$/, "")}${path}?token=${encodeURIComponent(token)}`;
