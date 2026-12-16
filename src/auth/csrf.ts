import { hmacSha256Hex, safeEqual } from "../crypto/index.ts";

/**
 * CSRF token derived from a secret and the session id (or any value that is stable for one visitor and unknown to
 * an attacker). Put it in a hidden form field or a header and check it with verifyCsrfToken. Stateless.
 */
export const deriveCsrfToken = (secret: string, sessionId: string): Promise<string> =>
  hmacSha256Hex(secret, `csrf:${sessionId}`);

/** True when `token` is the CSRF token of this session (constant time). */
export const verifyCsrfToken = async (secret: string, sessionId: string, token: string): Promise<boolean> =>
  safeEqual(await deriveCsrfToken(secret, sessionId), token);
