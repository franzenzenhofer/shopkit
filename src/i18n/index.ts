/**
 * i18n: a tiny translator (`{var}` interpolation, plurals via Intl.PluralRules), de-AT formatting for dates, numbers
 * and percents, and Accept-Language negotiation. Intl only, no catalogs shipped.
 */
export {
  DEFAULT_LOCALE, DEFAULT_TIME_ZONE, formatDate, formatDateTime, formatNumber, formatPercent, type DateFormatOptions,
  type DateTimeFormatOptions, type NumberFormatOptions,
} from "./format.ts";
export { negotiateLocale } from "./negotiate.ts";
export {
  createTranslator, type MessageNode, type Messages, type Translate, type TranslatorOptions, type Variables,
} from "./translator.ts";
