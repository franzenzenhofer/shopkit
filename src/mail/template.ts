import { fail } from "../errors/index.ts";

export interface RenderOptions {
  /** Escape every value for HTML (& < > " '). Default false (plain text). */
  readonly html?: boolean;
}

const HTML_ESCAPES: Readonly<Record<string, string>> = {
  "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;",
};

/** Escapes text for use inside HTML content or a quoted attribute. */
export const escapeHtml = (value: string): string => value.replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch] ?? ch);

/**
 * Replaces `{{name}}` placeholders (spaces inside the braces allowed) with values. A placeholder without a value
 * throws `mail_template_missing_var`, so a typo never reaches a customer. `html: true` escapes the values.
 */
export const renderTemplate = (
  template: string,
  vars: Readonly<Record<string, string | number>>,
  options: RenderOptions = {},
): string =>
  template.replace(/\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}/g, (_match, name: string) => {
    if (!Object.hasOwn(vars, name)) {
      return fail({
        code: "mail_template_missing_var",
        message: `Template placeholder '{{${name}}}' has no value.`,
        fix: `Pass a value for '${name}' in the vars object (known: ${Object.keys(vars).join(", ") || "none"}).`,
        details: { name },
      });
    }
    const text = String(vars[name]);
    return options.html === true ? escapeHtml(text) : text;
  });
