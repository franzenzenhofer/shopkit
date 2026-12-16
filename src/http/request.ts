import { fail } from "../errors/index.ts";

export interface PageParamsOptions {
  /** Largest allowed `limit`; a bigger request is clamped to it. Default 100. */
  readonly maxLimit?: number;
  /** Used when the URL has no `limit`. Default 20 (or `maxLimit` if smaller). */
  readonly defaultLimit?: number;
}

export interface PageParams {
  readonly limit: number;
  readonly cursor?: string;
}

const DEFAULT_MAX_LIMIT = 100;
const DEFAULT_LIMIT = 20;
const MAX_CURSOR_LENGTH = 1024;

const badParams = (message: string): never =>
  fail({ code: "http_bad_page_params", status: 400, message, fix: "Use ?limit=<integer >= 1>&cursor=<value from the previous page>." });

/** Reads `?limit=&cursor=`. A missing limit gets the default, a too large one is clamped to `maxLimit`, junk fails with 400. */
export const pageParams = (url: URL | string, options: PageParamsOptions = {}): PageParams => {
  const params = (typeof url === "string" ? new URL(url) : url).searchParams;
  const maxLimit = options.maxLimit ?? DEFAULT_MAX_LIMIT;
  const raw = params.get("limit");
  let limit = Math.min(options.defaultLimit ?? DEFAULT_LIMIT, maxLimit);
  if (raw !== null) {
    if (!/^[0-9]+$/.test(raw) || Number(raw) < 1) badParams(`limit must be a positive integer, got '${raw}'.`);
    limit = Math.min(Number(raw), maxLimit);
  }
  const cursor = params.get("cursor");
  if (cursor === null || cursor === "") return { limit };
  if (cursor.length > MAX_CURSOR_LENGTH) badParams(`cursor is longer than ${MAX_CURSOR_LENGTH} characters.`);
  return { limit, cursor };
};

export interface IdempotencyOptions {
  /** Fail with 400 when the header is missing (default: return `undefined`). */
  readonly required?: boolean;
}

const KEY_PATTERN = /^[\x21-\x7e]{1,255}$/;

/** Reads the `Idempotency-Key` header: 1-255 printable ASCII characters, no spaces. */
export const idempotencyKeyOf = (request: Request, options: IdempotencyOptions = {}): string | undefined => {
  const key = request.headers.get("idempotency-key");
  if (key === null) {
    if (options.required === true) {
      fail({ code: "http_idempotency_key_missing", status: 400, message: "The Idempotency-Key header is required.",
        fix: "Send a unique value per logical request, e.g. 'Idempotency-Key: <uuid>'." });
    }
    return undefined;
  }
  if (!KEY_PATTERN.test(key)) {
    fail({ code: "http_idempotency_key_invalid", status: 400,
      message: "The Idempotency-Key must be 1-255 printable ASCII characters without spaces.",
      fix: "Use a UUID or another short token." });
  }
  return key;
};
