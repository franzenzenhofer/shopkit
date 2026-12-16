import { hmacSha256Hex, safeEqual } from "../crypto/index.ts";
import { fail } from "../errors/index.ts";

/**
 * CSRF token derived from a secret and the session id (or any value that is stable for one visitor and unknown to
 * an attacker). Put it in a hidden form field or a header and check it with verifyCsrfToken. Stateless.
 */
export const deriveCsrfToken = async (secret: string, sessionId: string): Promise<string> => {
  if (secret === "" || sessionId === "") {
    return fail({ code: "csrf_bad_input", message: "The CSRF secret and the session id must not be empty.",
      fix: "Derive the token from a real secret and a per-visitor session id." });
  }
  return hmacSha256Hex(secret, `csrf:${sessionId}`);
};

/** True when `token` is the CSRF token of this session (constant time). */
export const verifyCsrfToken = async (secret: string, sessionId: string, token: string): Promise<boolean> =>
  safeEqual(await deriveCsrfToken(secret, sessionId), token);
