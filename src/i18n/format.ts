/** Locale-aware date and number formatting on Intl. Defaults: de-AT, time zone Europe/Vienna. */
import { fail } from "../errors/index.ts";

export const DEFAULT_LOCALE = "de-AT";
export const DEFAULT_TIME_ZONE = "Europe/Vienna";

export interface DateFormatOptions {
  readonly locale?: string;
  /** IANA time zone. Default "Europe/Vienna". */
  readonly timeZone?: string;
  /** Intl dateStyle. Default "medium" (16.12.2026). */
  readonly dateStyle?: "short" | "medium" | "long" | "full";
}

export interface DateTimeFormatOptions extends DateFormatOptions {
  /** Intl timeStyle. Default "short" (14:30). */
  readonly timeStyle?: "short" | "medium" | "long";
}

export interface NumberFormatOptions {
  readonly locale?: string;
  readonly minimumFractionDigits?: number;
  readonly maximumFractionDigits?: number;
}

const toDate = (value: Date | number | string): Date => {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return fail({ code: "i18n_bad_date", message: `${String(value)} is not a valid date.`,
      fix: "Pass a Date, epoch milliseconds or an ISO string." });
  }
  return date;
};

const guarded = <T>(run: () => T, locale: string, timeZone: string): T => {
  try {
    return run();
  } catch (error) {
    if (error instanceof RangeError) {
      return fail({ code: "i18n_bad_locale", message: `Locale "${locale}" or time zone "${timeZone}" is not valid: ${error.message}.`,
        fix: 'Use a BCP 47 locale such as "de-AT" and an IANA time zone such as "Europe/Vienna".', details: { locale, timeZone } });
    }
    throw error;
  }
};

/** "16.12.2026" (de-AT, medium). */
export const formatDate = (value: Date | number | string, options: DateFormatOptions = {}): string => {
  const { locale = DEFAULT_LOCALE, timeZone = DEFAULT_TIME_ZONE, dateStyle = "medium" } = options;
  return guarded(() => new Intl.DateTimeFormat(locale, { dateStyle, timeZone }).format(toDate(value)), locale, timeZone);
};

/** "16.12.2026, 14:30" (de-AT, medium date, short time). */
export const formatDateTime = (value: Date | number | string, options: DateTimeFormatOptions = {}): string => {
  const { locale = DEFAULT_LOCALE, timeZone = DEFAULT_TIME_ZONE, dateStyle = "medium", timeStyle = "short" } = options;
  return guarded(() => new Intl.DateTimeFormat(locale, { dateStyle, timeStyle, timeZone }).format(toDate(value)), locale, timeZone);
};

const assertFinite = (value: number): number => {
  if (Number.isFinite(value)) return value;
  return fail({ code: "i18n_bad_number", message: `${String(value)} is not a finite number.`, fix: "Pass a finite number." });
};

/** "1.234,5" (de-AT). Pass fraction digits to fix the decimals. */
export const formatNumber = (value: number, options: NumberFormatOptions = {}): string => {
  const { locale = DEFAULT_LOCALE, ...digits } = options;
  return guarded(() => new Intl.NumberFormat(locale, digits).format(assertFinite(value)), locale, DEFAULT_TIME_ZONE);
};

/** A ratio as percent: `formatPercent(0.256)` -> "26 %" (de-AT), `formatPercent(0.256, { maximumFractionDigits: 1 })` -> "25,6 %". */
export const formatPercent = (ratio: number, options: NumberFormatOptions = {}): string => {
  const { locale = DEFAULT_LOCALE, ...digits } = options;
  return guarded(() => new Intl.NumberFormat(locale, { style: "percent", ...digits }).format(assertFinite(ratio)), locale, DEFAULT_TIME_ZONE);
};
