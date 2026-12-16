import { fail } from "../errors/index.ts";

/** Readable alphabet: no 0, O, 1, I or L, so a code survives being read aloud or typed from paper. */
export const READABLE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
/** Letters and digits, for opaque ids. */
export const BASE62_ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

/** Source of random bytes. The default is `crypto.getRandomValues`; pass your own for repeatable output. */
export type RandomBytes = (length: number) => Uint8Array;
export const cryptoRandom: RandomBytes = (length) => crypto.getRandomValues(new Uint8Array(length));

export interface CodeOptions {
  readonly alphabet?: string;
  /** Number of groups after the prefix. Default 3. */
  readonly groups?: number;
  /** Characters per group. Default 4. */
  readonly groupSize?: number;
  /** Fixed first part, for example "GIFT" gives GIFT-XXXX-XXXX-XXXX. */
  readonly prefix?: string;
  /** Replace the last character of the body with a check character (weighted sum mod N). */
  readonly checksum?: boolean;
  readonly random?: RandomBytes;
}

const MAX_SAMPLING_ROUNDS = 100;
const DEFAULT_GROUPS = 3;
const DEFAULT_GROUP_SIZE = 4;
const DEFAULT_ID_LENGTH = 20;

const checkAlphabet = (alphabet: string): void => {
  if (alphabet.length < 2 || alphabet.length > 256 || new Set(alphabet).size !== alphabet.length) {
    fail({ code: "invalid_alphabet", message: "An alphabet needs 2 to 256 different characters.",
      fix: "Pass a string such as READABLE_ALPHABET without repeated characters." });
  }
};

/** Random characters from `alphabet`, every character equally likely (bytes that would bias the result are dropped). */
export const randomChars = (alphabet: string, length: number, random: RandomBytes = cryptoRandom): string => {
  checkAlphabet(alphabet);
  const limit = 256 - (256 % alphabet.length);
  let out = "";
  for (let round = 0; out.length < length && round < MAX_SAMPLING_ROUNDS; round += 1) {
    for (const byte of random(length * 2)) {
      if (byte < limit && out.length < length) out += alphabet.charAt(byte % alphabet.length);
    }
  }
  if (out.length < length) {
    fail({ code: "random_source_unusable", message: "The random source did not deliver usable bytes.",
      fix: "Pass a `random` function that returns uniformly random bytes, or leave it out." });
  }
  return out;
};

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

/**
 * Weighted sum, from the right. Weights are the integers coprime to the alphabet size (1, then 3, 7, 9 ... for
 * base 10), the check character itself has weight 1. A coprime weight can be undone mod N, so any single wrong
 * character always changes the sum and is caught (Luhn doubling is not injective for odd alphabets like ours).
 */
const weightedSum = (indices: readonly number[], base: number): number => {
  let weight = 1;
  let sum = 0;
  for (let i = indices.length - 1; i >= 0; i -= 1) {
    do { weight += 1; } while (gcd(weight, base) !== 1);
    sum += weight * (indices[i] ?? 0);
  }
  return sum;
};

const toIndices = (text: string, alphabet: string): number[] | undefined => {
  const indices = [...text].map((char) => alphabet.indexOf(char));
  return indices.includes(-1) ? undefined : indices;
};

/** The check character (weighted sum mod N, catches every single wrong character) for `payload` (every character must be in the alphabet). */
export const checkCharacter = (payload: string, alphabet: string = READABLE_ALPHABET): string => {
  checkAlphabet(alphabet);
  const indices = toIndices(payload, alphabet);
  if (indices === undefined) {
    return fail({ code: "invalid_code_character", message: `"${payload}" has characters outside the alphabet.`,
      fix: "Use only characters from the alphabet you generate with." });
  }
  const base = alphabet.length;
  return alphabet.charAt((base - (weightedSum(indices, base) % base)) % base);
};

const settings = (options: CodeOptions) => ({
  alphabet: options.alphabet ?? READABLE_ALPHABET,
  groups: options.groups ?? DEFAULT_GROUPS,
  groupSize: options.groupSize ?? DEFAULT_GROUP_SIZE,
  prefix: (options.prefix ?? "").toUpperCase(),
});

/** Adds the prefix and a dash between groups to a compact body: `groupCode("ABCDEFGH", ...)`. */
const groupBody = (body: string, groupSize: number, prefix: string): string => {
  const parts = prefix === "" ? [] : [prefix];
  for (let i = 0; i < body.length; i += groupSize) parts.push(body.slice(i, i + groupSize));
  return parts.join("-");
};

/** A fresh code such as `GIFT-7KQ2-M9XA-D4TR`. With `checksum` the last character lets `verifyCode` catch typos. */
export const randomCode = (options: CodeOptions = {}): string => {
  const { alphabet, groups, groupSize, prefix } = settings(options);
  const length = groups * groupSize;
  if (!Number.isInteger(length) || length < 2) {
    fail({ code: "invalid_code_shape", message: "A code needs at least 2 characters (groups x groupSize).",
      fix: "Use whole numbers, for example groups: 3, groupSize: 4." });
  }
  const random = options.random ?? cryptoRandom;
  const body = options.checksum === true
    ? randomChars(alphabet, length - 1, random)
    : randomChars(alphabet, length, random);
  const full = options.checksum === true ? body + checkCharacter(body, alphabet) : body;
  return groupBody(full, groupSize, prefix);
};

/** Compact form of anything a person typed: upper case, without spaces, dashes, dots or underscores. */
export const normaliseCode = (input: string): string => input.toUpperCase().replace(/[\s\-_.]/g, "");

/** Canonical dashed spelling of a typed code, or undefined when it cannot be a code of this shape (checksum included). */
export const parseCode = (input: string, options: CodeOptions = {}): string | undefined => {
  const { alphabet, groups, groupSize, prefix } = settings(options);
  const compact = normaliseCode(input);
  if (!compact.startsWith(prefix)) return undefined;
  const body = compact.slice(prefix.length);
  if (body.length !== groups * groupSize || toIndices(body, alphabet) === undefined) return undefined;
  if (options.checksum === true && checkCharacter(body.slice(0, -1), alphabet) !== body.slice(-1)) return undefined;
  return groupBody(body, groupSize, prefix);
};

/** True when `input` is a well-formed code of this shape (and, with `checksum`, has a valid check character). */
export const verifyCode = (input: string, options: CodeOptions = {}): boolean => parseCode(input, options) !== undefined;

/** An id with a readable type prefix, for example `ord_V1StGXR8Z5jdHi6B-myT`. */
export const newId = (prefix: string, random: RandomBytes = cryptoRandom, length: number = DEFAULT_ID_LENGTH): string => {
  if (!/^[a-z][a-z0-9]*$/.test(prefix)) {
    fail({ code: "invalid_id_prefix", message: `Id prefix "${prefix}" is not allowed.`,
      fix: 'Use lower case letters and digits starting with a letter, for example "ord".' });
  }
  return `${prefix}_${randomChars(BASE62_ALPHABET, length, random)}`;
};

/** A document number such as `INV-2026-000001`. */
export const formatNumber = (prefix: string, year: number, n: number, width = 6): string => {
  if (!Number.isInteger(n) || n < 0 || !Number.isInteger(year)) {
    fail({ code: "invalid_number", message: `Cannot format number ${n} for year ${year}.`,
      fix: "Pass whole numbers: a year such as 2026 and a counter value of 0 or more." });
  }
  return `${prefix}-${year}-${String(n).padStart(width, "0")}`;
};

/** Where a counter keeps its value. Both functions may be sync or async (Map, KV, Durable Object, SQL). */
export interface CounterStore {
  readonly get: (key: string) => number | undefined | null | Promise<number | undefined | null>;
  readonly set: (key: string, value: number) => void | Promise<void>;
}

/**
 * The next value of a gap-free counter: 1, 2, 3 ... The new value is stored BEFORE it is returned, so a failed
 * `set` consumes no number. The store must run one call at a time (a Durable Object or a SQL transaction),
 * otherwise two parallel calls can read the same value.
 */
export const nextNumber = async (store: CounterStore, key: string): Promise<number> => {
  const current = (await store.get(key)) ?? 0;
  if (!Number.isInteger(current) || current < 0) {
    return fail({ code: "counter_corrupt", message: `Counter "${key}" holds ${String(current)}, not a whole number.`,
      fix: "Repair the stored value by hand; never guess it, a gap or a repeat breaks invoice numbering." });
  }
  const next = current + 1;
  await store.set(key, next);
  return next;
};
