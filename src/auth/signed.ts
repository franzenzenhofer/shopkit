import { base64urlDecode, base64urlEncode, hmacSha256Hex, safeEqual } from "../crypto/index.ts";

export type VerifyResult =
  | { readonly ok: true; readonly payload: string; readonly expires: number }
  | { readonly ok: false; readonly reason: "malformed" | "bad_signature" | "expired" };

const mac = (secret: string, body: string, expires: number): Promise<string> =>
  hmacSha256Hex(secret, `${body}.${expires}`);

/**
 * Signs a text payload with an absolute expiry (unix seconds). The result `base64url(payload).expires.signature`
 * is safe in a cookie or URL and cannot be changed without the secret.
 */
export const signValue = async (secret: string, payload: string, expires: number): Promise<string> => {
  const body = base64urlEncode(payload);
  return `${body}.${expires}.${await mac(secret, body, expires)}`;
};

/** Checks signature (constant time) and expiry; returns the payload or the reason it was refused. */
export const verifyValue = async (secret: string, value: string, now: number): Promise<VerifyResult> => {
  const parts = value.split(".");
  const [body, expiresText, signature] = parts;
  const expires = Number(expiresText);
  if (parts.length !== 3 || body === undefined || signature === undefined || !/^-?\d+$/.test(expiresText ?? "")
    || !Number.isSafeInteger(expires)) {
    return { ok: false, reason: "malformed" };
  }
  if (!safeEqual(signature, await mac(secret, body, expires))) return { ok: false, reason: "bad_signature" };
  if (expires <= now) return { ok: false, reason: "expired" };
  const payload = base64urlDecode(body);
  return payload === undefined ? { ok: false, reason: "malformed" } : { ok: true, payload, expires };
};
