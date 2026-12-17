import { base64urlDecode, base64urlEncode, hmacSha256Hex, safeEqual } from "../crypto/index.ts";
import { fail } from "../errors/index.ts";
import { assertUnixSeconds, MAX_UNIX_SECONDS } from "../time/index.ts";

export type VerifyResult =
  | { readonly ok: true; readonly payload: string; readonly expires: number }
  | { readonly ok: false; readonly reason: "malformed" | "bad_signature" | "expired" };

const PURPOSE = /^[a-z0-9-]+$/;

/** The purpose is part of the signed text, so a token made for one job never passes a check for another. */
const scope = (purpose: string | undefined): string => {
  if (purpose === undefined) return "";
  if (PURPOSE.test(purpose)) return `signed:${purpose}:`;
  return fail({ code: "auth_bad_purpose", message: `Purpose "${purpose}" is not allowed.`,
    fix: 'Use lower case letters, digits and dashes, for example "session".' });
};

interface Signed { readonly body: string; readonly expires: number; readonly purpose: string | undefined }

const mac = (secret: string, { body, expires, purpose }: Signed): Promise<string> =>
  hmacSha256Hex(secret, `${scope(purpose)}${body}.${expires}`);

/**
 * Signs a text payload with an absolute expiry (unix seconds). The result `base64url(payload).expires.signature`
 * is safe in a cookie or URL and cannot be changed without the secret. Give every kind of token its own `purpose`
 * ("session", "download") and pass the same one to `verifyValue`: then one kind is never accepted as another.
 */
export const signValue = async (secret: string, payload: string, expires: number, purpose?: string): Promise<string> => {
  if (!Number.isSafeInteger(assertUnixSeconds(expires, "expires"))) {
    fail({ code: "time_invalid", message: `expires ${expires} is not a whole number.`, fix: "Pass whole unix seconds." });
  }
  const body = base64urlEncode(payload);
  return `${body}.${expires}.${await mac(secret, { body, expires, purpose })}`;
};

/**
 * Checks signature (constant time), purpose and expiry; returns the payload or the reason it was refused.
 * Throws `time_invalid` when `now` is missing or not in unix seconds: a broken clock never lets a token through.
 */
export const verifyValue = async (secret: string, value: string, now: number, purpose?: string): Promise<VerifyResult> => {
  assertUnixSeconds(now);
  const parts = value.split(".");
  const [body, expiresText, signature] = parts;
  const expires = Number(expiresText);
  if (parts.length !== 3 || body === undefined || signature === undefined || !/^-?\d+$/.test(expiresText ?? "")
    || !Number.isSafeInteger(expires) || expires >= MAX_UNIX_SECONDS) {
    return { ok: false, reason: "malformed" };
  }
  if (!safeEqual(signature, await mac(secret, { body, expires, purpose }))) return { ok: false, reason: "bad_signature" };
  if (expires <= now) return { ok: false, reason: "expired" };
  const payload = base64urlDecode(body);
  return payload === undefined ? { ok: false, reason: "malformed" } : { ok: true, payload, expires };
};
