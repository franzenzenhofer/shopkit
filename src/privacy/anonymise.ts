import { hmacSha256Hex, sha256Hex } from "../crypto/index.ts";
import { fail } from "../errors/index.ts";

/** How a personal field is replaced: a "deleted customer <hash>" label, a unique dead e-mail, "" or null. */
export type FieldMode = "label" | "email" | "blank" | "null";

export type PlainRecord = Readonly<Record<string, unknown>>;

export interface AnonymisationRules {
  /** Personal fields and how each is replaced. Nested ones with a path: "address.name". */
  readonly personal: Readonly<Record<string, FieldMode>>;
  /** Accounting fields that must survive untouched (numbers, amounts, dates). Must not overlap `personal`. */
  readonly keep: readonly string[];
}

export type AnonymisationPlan = Readonly<Record<string, string | null>>;

export const HASH_PREFIX_LENGTH = 12;
export const DELETED_EMAIL_DOMAIN = "deleted.invalid";

const normalise = (value: string): string => value.trim().toLowerCase();

/**
 * Short stable code of an identifier, so records of one person stay linkable. Always pass `secret` (a long random value
 * from your server settings): without it the code is a plain SHA-256, and anyone who guesses the address can check it.
 */
export const hashPrefix = async (identifier: string, secret?: string): Promise<string> =>
  (secret === undefined ? await sha256Hex(identifier) : await hmacSha256Hex(secret, identifier)).slice(0, HASH_PREFIX_LENGTH);

/** `deleted-<hash>@deleted.invalid`: unique per address, never deliverable. The address is lowercased and trimmed first. */
export const anonymiseEmail = async (email: string, secret?: string): Promise<string> =>
  `deleted-${await hashPrefix(normalise(email), secret)}@${DELETED_EMAIL_DOMAIN}`;

/** `deleted customer <hash>`: the same name always gives the same label. */
export const anonymiseName = async (name: string, secret?: string): Promise<string> =>
  `deleted customer ${await hashPrefix(normalise(name), secret)}`;

const replacement = (mode: FieldMode, prefix: string): string | null => {
  if (mode === "label") return `deleted customer ${prefix}`;
  if (mode === "email") return `deleted-${prefix}@${DELETED_EMAIL_DOMAIN}`;
  return mode === "blank" ? "" : null;
};

/** The replacement value of every personal field. Fails when a field is both personal and kept. */
export const planAnonymisation = (rules: AnonymisationRules, prefix: string): AnonymisationPlan => {
  const clash = rules.keep.find((field) => Object.hasOwn(rules.personal, field));
  if (clash !== undefined) {
    return fail({ code: "privacy.field_clash", message: `field '${clash}' is both personal and kept`,
      fix: "Remove the field from either `personal` or `keep`." });
  }
  return Object.fromEntries(Object.entries(rules.personal).map(([field, mode]) => [field, replacement(mode, prefix)]));
};

const isPlain = (value: unknown): value is PlainRecord => {
  if (typeof value !== "object" || value === null) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};

interface Walk {
  readonly plan: AnonymisationPlan;
  /** Last part of every personal field, lower case: a field with such a name must be planned or kept on purpose. */
  readonly names: ReadonlySet<string>;
  readonly keep: readonly string[];
}

const missed = (path: string): never =>
  fail({ code: "privacy.field_missed", message: `field '${path}' looks personal but the plan does not cover it`,
    fix: `Add '${path}' to \`personal\`, or pass it in \`keep\` when it is not about the person.`, details: { path } });

const anonymiseValue = (value: unknown, path: string, walk: Walk): unknown => {
  if (Array.isArray(value)) return value.map((item) => anonymiseValue(item, path, walk));
  if (typeof value !== "object" || value === null || value instanceof Date) return value;
  if (!isPlain(value)) {
    return fail({ code: "privacy.not_plain", message: `'${path}' is not plain data, so nobody can see what is in it`,
      fix: "Convert the record to plain objects first (JSON), or pass the field in `keep`.", details: { path } });
  }
  return Object.fromEntries(Object.entries(value).map(([field, child]) => {
    const at = path === "" ? field : `${path}.${field}`;
    if (Object.hasOwn(walk.plan, at)) return [field, walk.plan[at]];
    if (walk.keep.includes(at)) return [field, child];
    return [field, walk.names.has(field.toLowerCase()) ? missed(at) : anonymiseValue(child, at, walk)];
  }));
};

/**
 * A copy of the record with its personal fields replaced; every other field is returned unchanged. Fields inside objects
 * and lists are planned with a path ("address.name", "contacts.email"). A field anywhere in the record that has the name
 * of a personal field (in any case) but is neither planned nor in `keep` throws `privacy.field_missed`.
 */
export const anonymiseRecord = (record: PlainRecord, plan: AnonymisationPlan, keep: readonly string[] = []): PlainRecord => {
  const names = new Set(Object.keys(plan).map((field) => field.slice(field.lastIndexOf(".") + 1).toLowerCase()));
  return anonymiseValue(record, "", { plan, names, keep }) as PlainRecord;
};
