/** Message catalogs with `{var}` interpolation and plural forms from Intl.PluralRules. */
import { fail } from "../errors/index.ts";

/** A message is text, or an object of plural forms ("zero" | "one" | "two" | "few" | "many" | "other"), or a nested group. */
export type MessageNode = string | { readonly [key: string]: MessageNode };
export type Messages = { readonly [key: string]: MessageNode };
export type Variables = Readonly<Record<string, string | number>>;

export interface TranslatorOptions {
  /** Catalogs by locale, for example `{ de: {...}, en: {...} }`. */
  readonly messages: Readonly<Record<string, Messages>>;
  /** The active locale. A regional tag ("de-AT") uses the catalog "de" when "de-AT" has none. */
  readonly locale: string;
  /** Catalog tried when the active one lacks a key. A key missing in both throws. */
  readonly fallback: string;
}

export type Translate = (key: string, variables?: Variables) => string;

const PLURAL_KEYS = ["zero", "one", "two", "few", "many", "other"];

const lookup = (catalog: Messages | undefined, key: string): MessageNode | undefined =>
  key.split(".").reduce<MessageNode | undefined>((node, part) => (typeof node === "object" ? node[part] : undefined), catalog);

const catalogFor = (messages: TranslatorOptions["messages"], locale: string): Messages | undefined =>
  messages[locale] ?? messages[locale.split("-")[0] ?? locale];

const isPluralGroup = (node: MessageNode): node is { readonly [key: string]: string } =>
  typeof node === "object" && Object.keys(node).length > 0 && Object.keys(node).every((key) => PLURAL_KEYS.includes(key));

const pickPlural = (group: { readonly [key: string]: string }, key: string, locale: string, variables: Variables): string => {
  const count = variables.count;
  if (typeof count !== "number") {
    return fail({ code: "i18n_missing_count", message: `"${key}" has plural forms but no numeric {count} was passed.`,
      fix: `Call t("${key}", { count: 3 }).`, details: { key } });
  }
  const category = count === 0 && group.zero !== undefined ? "zero" : new Intl.PluralRules(locale).select(count);
  const form = group[category] ?? group.other;
  if (form !== undefined) return form;
  return fail({ code: "i18n_missing_plural", message: `"${key}" has no "${category}" or "other" form for ${locale}.`,
    fix: 'Add an "other" form to the message.', details: { key, category } });
};

const interpolate = (text: string, variables: Variables, key: string): string =>
  text.replace(/\{(\w+)\}/g, (_match, name: string) => {
    const value = Object.hasOwn(variables, name) ? variables[name] : undefined;
    if (value !== undefined) return String(value);
    return fail({ code: "i18n_missing_variable", message: `"${key}" needs {${name}} but it was not passed.`,
      fix: `Pass { ${name}: ... } as the second argument.`, details: { key, variable: name } });
  });

/**
 * Builds `t(key, variables?)`. Keys may be dotted ("cart.title"). `{name}` is replaced by the variable; a message that
 * is an object of plural forms is chosen by `variables.count` (also available as `{count}`). Missing keys, variables
 * and counts throw `i18n_*` errors, so a gap in a translation shows up in tests instead of in front of customers.
 */
export const createTranslator = (options: TranslatorOptions): Translate => {
  const { messages, locale, fallback } = options;
  if (catalogFor(messages, fallback) === undefined) {
    fail({ code: "i18n_no_fallback", message: `No catalog for the fallback locale "${fallback}".`,
      fix: "Add a catalog for the fallback locale to `messages`.", details: { fallback } });
  }
  return (key, variables = {}) => {
    const order = [locale, fallback];
    for (const tag of order) {
      const node = lookup(catalogFor(messages, tag), key);
      if (typeof node === "string") return interpolate(node, variables, key);
      if (node !== undefined && isPluralGroup(node)) return interpolate(pickPlural(node, key, tag, variables), variables, key);
    }
    return fail({ code: "i18n_missing_key", message: `No message "${key}" in "${locale}" or "${fallback}".`,
      fix: `Add "${key}" to the "${fallback}" catalog.`, details: { key, locale, fallback } });
  };
};
