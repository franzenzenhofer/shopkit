/**
 * Small crypto helpers on Web Crypto only (runs in Node 20+, Workers, Deno, browsers).
 */
import { fail } from "../errors/index.ts";

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });
const HEX_RADIX = 16;
const HEX_WIDTH = 2;
const MAX_RANDOM_BYTES = 1024;

/** Bytes as lower-case hex. */
export const bytesToHex = (bytes: Uint8Array): string =>
  Array.from(bytes, (b) => b.toString(HEX_RADIX).padStart(HEX_WIDTH, "0")).join("");

const toBytes = (input: string | Uint8Array): Uint8Array => (typeof input === "string" ? encoder.encode(input) : input);

/** SHA-256 of a text (UTF-8) or bytes as lower-case hex. */
export const sha256Hex = async (input: string | Uint8Array): Promise<string> =>
  bytesToHex(new Uint8Array(await crypto.subtle.digest("SHA-256", toBytes(input) as BufferSource)));

/** HMAC-SHA256 of a message under a secret (both UTF-8 text or bytes) as lower-case hex. */
export const hmacSha256Hex = async (secret: string | Uint8Array, message: string | Uint8Array): Promise<string> => {
  if (secret.length === 0) {
    return fail({ code: "crypto_empty_secret", message: "The secret is empty.",
      fix: "Pass a long random secret from your environment, for example randomToken(32)." });
  }
  const key = await crypto.subtle.importKey("raw", toBytes(secret) as BufferSource, { name: "HMAC", hash: "SHA-256" },
    false, ["sign"]);
  return bytesToHex(new Uint8Array(await crypto.subtle.sign("HMAC", key, toBytes(message) as BufferSource)));
};

/**
 * Constant-time comparison of two strings. Equal lengths are compared without early exit; a length difference
 * returns false at once (lengths are not secret for hex digests and tokens).
 */
export const safeEqual = (a: string, b: string): boolean => {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
};

/** Bytes to URL-safe base64 without padding (RFC 4648 section 5). */
export const base64urlEncodeBytes = (bytes: Uint8Array): string => {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

/** Inverse of base64urlEncodeBytes; undefined for anything that is not URL-safe base64. */
export const base64urlDecodeBytes = (value: string): Uint8Array | undefined => {
  if (!/^[A-Za-z0-9_-]*$/.test(value) || value.length % 4 === 1) return undefined;
  try {
    const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
    return Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
  } catch {
    return undefined;
  }
};

/** UTF-8 text to URL-safe base64 without padding. */
export const base64urlEncode = (text: string): string => base64urlEncodeBytes(encoder.encode(text));

/** Inverse of base64urlEncode; undefined when the input is not valid URL-safe base64 of UTF-8 text. */
export const base64urlDecode = (value: string): string | undefined => {
  const bytes = base64urlDecodeBytes(value);
  if (bytes === undefined) return undefined;
  try {
    return decoder.decode(bytes);
  } catch {
    return undefined;
  }
};

/** A random token of `bytes` random bytes (default 32 = 256 bits) as URL-safe base64 (no padding). */
export const randomToken = (bytes = 32): string => {
  if (!Number.isInteger(bytes) || bytes < 1 || bytes > MAX_RANDOM_BYTES) {
    return fail({
      code: "crypto_bad_length",
      message: `randomToken needs 1 to ${MAX_RANDOM_BYTES} bytes, got ${bytes}.`,
      fix: "Pass an integer byte count, for example randomToken(32).",
    });
  }
  return base64urlEncodeBytes(crypto.getRandomValues(new Uint8Array(bytes)));
};
