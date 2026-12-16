import { fail } from "../errors/index.ts";

/** How a personal field is replaced: a "deleted customer <hash>" label, a unique dead e-mail, "" or null. */
export type FieldMode = "label" | "email" | "blank" | "null";

export type PlainRecord = Readonly<Record<string, unknown>>;

export interface AnonymisationRules {
  /** Personal fields and how each is replaced. */
  readonly personal: Readonly<Record<string, FieldMode>>;
  /** Accounting fields that must survive untouched (numbers, amounts, dates). Must not overlap `personal`. */
  readonly keep: readonly string[];
}

export type AnonymisationPlan = Readonly<Record<string, string | null>>;

export const HASH_PREFIX_LENGTH = 12;
export const DELETED_EMAIL_DOMAIN = "deleted.invalid";

const toHex = (bytes: ArrayBuffer): string =>
  [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");

/** Short stable hash of an identifier (SHA-256 via Web Crypto), so records of one person stay linkable. */
export const hashPrefix = async (identifier: string): Promise<string> =>
  toHex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(identifier))).slice(0, HASH_PREFIX_LENGTH);

/** `deleted-<hash>@deleted.invalid`: unique per address, never deliverable. The address is lowercased and trimmed first. */
export const anonymiseEmail = async (email: string): Promise<string> =>
  `deleted-${await hashPrefix(email.trim().toLowerCase())}@${DELETED_EMAIL_DOMAIN}`;

/** `deleted customer <hash>`: the same name always gives the same label. */
export const anonymiseName = async (name: string): Promise<string> =>
  `deleted customer ${await hashPrefix(name.trim().toLowerCase())}`;

const replacement = (mode: FieldMode, prefix: string): string | null => {
  if (mode === "label") return `deleted customer ${prefix}`;
  if (mode === "email") return `deleted-${prefix}@${DELETED_EMAIL_DOMAIN}`;
  return mode === "blank" ? "" : null;
};

/** The replacement value of every personal field. Fails when a field is both personal and kept. */
export const planAnonymisation = (rules: AnonymisationRules, prefix: string): AnonymisationPlan => {
  const clash = rules.keep.find((field) => field in rules.personal);
  if (clash !== undefined) {
    return fail({ code: "privacy.field_clash", message: `field '${clash}' is both personal and kept`,
      fix: "Remove the field from either `personal` or `keep`." });
  }
  return Object.fromEntries(Object.entries(rules.personal).map(([field, mode]) => [field, replacement(mode, prefix)]));
};

/** A copy of the record with its personal fields replaced; every other field is returned unchanged. */
export const anonymiseRecord = (record: PlainRecord, plan: AnonymisationPlan): PlainRecord =>
  ({ ...record, ...Object.fromEntries(Object.entries(plan).filter(([field]) => field in record)) });
