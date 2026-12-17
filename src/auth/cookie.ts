import { fail } from "../errors/index.ts";

export interface CookieOptions {
  readonly maxAgeSec: number;
  readonly path?: string;
  readonly domain?: string;
  readonly sameSite?: "Lax" | "Strict" | "None";
  readonly secure?: boolean;
  readonly httpOnly?: boolean;
}

const TOKEN = /^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/;
const VALUE = /^[\x21\x23-\x2b\x2d-\x3a\x3c-\x5b\x5d-\x7e]*$/;
const ATTRIBUTE = /^[^\s;,\x00-\x1f\x7f]+$/;

const assertCookie = (name: string, value: string): void => {
  if (!TOKEN.test(name) || !VALUE.test(value)) {
    fail({
      code: "cookie_invalid",
      message: "Cookie name or value contains characters that are not allowed.",
      fix: "Use a plain token name and a value without spaces, quotes, commas, semicolons or backslashes; "
        + "encodeURIComponent() the value or use a signed value (base64url).",
    });
  }
};

/** A `Set-Cookie` header value. Defaults: Path=/, HttpOnly, Secure, SameSite=Lax. */
export const serializeCookie = (name: string, value: string, options: CookieOptions): string => {
  assertCookie(name, value);
  if (!Number.isFinite(options.maxAgeSec) || (options.sameSite === "None" && options.secure === false)) {
    fail({ code: "cookie_invalid", message: "Max-Age must be a finite number and SameSite=None needs Secure.",
      fix: "Pass maxAgeSec in seconds and leave secure on (the default) for SameSite=None." });
  }
  if (options.sameSite !== undefined && !["Lax", "Strict", "None"].includes(options.sameSite)) {
    fail({ code: "cookie_invalid", message: "SameSite is not valid.", fix: 'Use "Lax", "Strict" or "None".' });
  }
  const path = options.path ?? "/";
  if (!ATTRIBUTE.test(path) || (options.domain !== undefined && !ATTRIBUTE.test(options.domain))) {
    fail({ code: "cookie_invalid", message: "Cookie path or domain is not valid.", fix: "Use a plain path like '/'." });
  }
  return [`${name}=${value}`, `Path=${path}`, ...(options.domain === undefined ? [] : [`Domain=${options.domain}`]),
    `Max-Age=${Math.floor(options.maxAgeSec)}`, `SameSite=${options.sameSite ?? "Lax"}`,
    ...(options.httpOnly === false ? [] : ["HttpOnly"]), ...(options.secure === false ? [] : ["Secure"])].join("; ");
};

/**
 * A `Set-Cookie` header value that removes the cookie. Path and domain must be the ones the cookie was set with,
 * otherwise the browser keeps it.
 */
export const clearCookie = (name: string, path = "/", domain?: string): string =>
  serializeCookie(name, "", { maxAgeSec: 0, path, ...(domain === undefined ? {} : { domain }) });

/** All cookies of a `Cookie` request header as a name/value record (first occurrence wins). */
export const parseCookies = (header: string | null | undefined): Readonly<Record<string, string>> => {
  const result: Record<string, string> = Object.create(null) as Record<string, string>;
  for (const part of (header ?? "").split(";")) {
    const at = part.indexOf("=");
    if (at < 1) continue;
    const name = part.slice(0, at).trim();
    if (!(name in result)) result[name] = part.slice(at + 1).trim();
  }
  return result;
};

/** The value of one cookie from a `Cookie` request header, or undefined. */
export const readCookie = (header: string | null | undefined, name: string): string | undefined =>
  Object.hasOwn(parseCookies(header), name) ? parseCookies(header)[name] : undefined;
