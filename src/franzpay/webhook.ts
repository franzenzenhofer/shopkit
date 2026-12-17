import { hmacSha256Hex, safeEqual } from "../crypto/index.ts";
import { fail } from "../errors/index.ts";
import { assertMillis } from "../time/index.ts";
import type { FranzPayEvent } from "./types.ts";

export const DEFAULT_TOLERANCE_SECONDS = 300;

export interface VerifyWebhookInput {
  /** The EXACT raw request body text (never re-serialised JSON). */
  readonly payload: string;
  /** Value of the `FranzPay-Signature` header: `t=<unix seconds>,v1=<hex>`. */
  readonly header: string | null | undefined;
  /** The endpoint's `whsec_...` secret. */
  readonly secret: string;
  readonly toleranceSeconds?: number;
  /** Current time in milliseconds (default `Date.now()`). */
  readonly now?: number;
}

const invalid = (code: string, message: string): never =>
  fail({ code, status: 400, message, fix: "Reject the request with 400. Verify against the raw body and the endpoint's whsec_ secret." });

const parseHeader = (header: string): { readonly t: number; readonly v1: readonly string[] } => {
  let t = Number.NaN;
  const v1: string[] = [];
  for (const part of header.split(",")) {
    const at = part.indexOf("=");
    const key = part.slice(0, at).trim();
    const value = part.slice(at + 1).trim();
    if (key === "t") t = Number(value);
    if (key === "v1") v1.push(value);
  }
  return { t, v1 };
};

/** The header value FranzPay would send; use it in tests or to simulate deliveries. `unixSeconds` is in seconds. */
export const signWebhook = async (secret: string, payload: string, unixSeconds: number): Promise<string> =>
  `t=${unixSeconds},v1=${await hmacSha256Hex(secret, `${unixSeconds}.${payload}`)}`;

/** Checks signature (constant time) and age, then returns the parsed event. Throws KitError, never returns a bad event. */
export const verifyWebhook = async (input: VerifyWebhookInput): Promise<FranzPayEvent> => {
  if (input.header === undefined || input.header === null || input.header === "") {
    invalid("webhook_signature_missing", "The FranzPay-Signature header is missing.");
  }
  const { t, v1 } = parseHeader(input.header as string);
  if (!Number.isFinite(t) || v1.length === 0) invalid("webhook_signature_malformed", "The FranzPay-Signature header is not t=...,v1=....");
  const tolerance = input.toleranceSeconds ?? DEFAULT_TOLERANCE_SECONDS;
  if (!Number.isFinite(tolerance) || tolerance < 0) {
    fail({ code: "webhook_bad_tolerance", message: `toleranceSeconds ${String(tolerance)} is not a number of seconds.`, fix: "Pass for example 300.", status: 500 });
  }
  const ageSeconds = Math.abs(assertMillis(input.now ?? Date.now()) / 1000 - t);
  if (ageSeconds > tolerance) invalid("webhook_too_old", `The signature timestamp is ${Math.round(ageSeconds)} s away from now (limit ${tolerance} s).`);
  const expected = await hmacSha256Hex(input.secret, `${t}.${input.payload}`);
  if (!v1.some((candidate) => safeEqual(candidate, expected))) invalid("webhook_signature_invalid", "The signature does not match this body and secret.");
  try {
    return JSON.parse(input.payload) as FranzPayEvent;
  } catch {
    return invalid("webhook_body_invalid", "The signed body is not JSON.");
  }
};
