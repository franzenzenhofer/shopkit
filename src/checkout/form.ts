/** Aggregates field validators over any form shape. Field names may be dotted paths ("address.postcode"). */
import { invalid, type FieldError, type FormError, type Validation, valid } from "./result.ts";

/** A validator gets the field value and the whole form (for cross-field rules such as postcode by country). */
export type FieldValidator = (value: unknown, form: Readonly<Record<string, unknown>>) => Validation<unknown>;

export interface FieldRule {
  readonly check: FieldValidator;
  /** Default true: an empty field gives `checkout_required`. With false an empty field is skipped. */
  readonly required?: boolean;
}

export type FormRules = Readonly<Record<string, FieldRule | FieldValidator>>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Reads "a.b.c" from nested objects; undefined when any step is missing. */
export const getPath = (form: unknown, path: string): unknown =>
  path.split(".").reduce<unknown>((node, key) => (isRecord(node) ? node[key] : undefined), form);

/** Returns a copy of `target` with `value` set at the dotted path (parents are created). */
export const setPath = (target: Readonly<Record<string, unknown>>, path: string, value: unknown): Record<string, unknown> => {
  const [head, ...rest] = path.split(".");
  const key = head ?? "";
  if (rest.length === 0) return { ...target, [key]: value };
  const child = isRecord(target[key]) ? target[key] : {};
  return { ...target, [key]: setPath(child, rest.join("."), value) };
};

const isEmpty = (value: unknown): boolean => value === undefined || value === null || (typeof value === "string" && value.trim() === "");

const runRule = (rule: FieldRule | FieldValidator, name: string, form: Record<string, unknown>): Validation<unknown> | undefined => {
  const { check, required = true } = typeof rule === "function" ? { check: rule } : rule;
  const value = getPath(form, name);
  if (!isEmpty(value)) return check(value, form);
  return required ? invalid("checkout_required", `${name} is required.`, `Fill in ${name}.`) : undefined;
};

/**
 * Runs every rule, never stops at the first problem. Ok: `value` holds the normalized values of the ruled fields in the
 * same nested shape (fields without a rule are dropped, optional empty fields are left out). Error: `error.fields`
 * maps each bad field name to its `{ code, message, fix }`.
 */
export const validateCheckout = (form: unknown, rules: FormRules): Validation<Record<string, unknown>> => {
  const source = isRecord(form) ? form : {};
  let output: Record<string, unknown> = {};
  const fields: Record<string, FieldError> = {};
  for (const [name, rule] of Object.entries(rules)) {
    const result = runRule(rule, name, source);
    if (result === undefined) continue;
    if (result.ok) output = setPath(output, name, result.value);
    else fields[name] = result.error;
  }
  const names = Object.keys(fields);
  if (names.length === 0) return valid(output);
  const error: FormError = { code: "checkout_invalid", message: `${names.length} field(s) need attention: ${names.join(", ")}.`,
    fix: "Show each field error next to its input; every entry in `fields` has its own fix.", fields };
  return { ok: false, error };
};
