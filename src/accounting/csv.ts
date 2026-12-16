import { assertCents } from "../money/index.ts";

export type CsvCell = string | number | boolean | null | undefined;

export interface CsvOptions {
  /** Field separator, default ",". Use ";" for German spreadsheets. */
  readonly delimiter?: "," | ";" | "\t";
  /** Prefix a UTF-8 byte order mark so Excel reads umlauts correctly. */
  readonly bom?: boolean;
  /** Prefix text cells that start with = + - @ (or tab/CR) with an apostrophe so spreadsheets never run them as formulas. Default true. */
  readonly neutraliseFormulas?: boolean;
}

const BOM = "\uFEFF";
const CRLF = "\r\n";
const FORMULA_START = /^[=+\-@\t\r]/;
const PLAIN_NUMBER = /^[-+]?\d+([.,]\d+)?$/;

const guard = (text: string): string => (FORMULA_START.test(text) && !PLAIN_NUMBER.test(text) ? `'${text}` : text);

/** One CSV field per RFC 4180: quoted when it holds the delimiter, a quote or a line break; quotes doubled. */
export const csvField = (cell: CsvCell, options: CsvOptions = {}): string => {
  if (cell === null || cell === undefined) return "";
  const raw = typeof cell === "string" && options.neutraliseFormulas !== false ? guard(cell) : String(cell);
  const delimiter = options.delimiter ?? ",";
  return /["\r\n]/.test(raw) || raw.includes(delimiter) ? `"${raw.replace(/"/g, '""')}"` : raw;
};

/** Rows of cells to CSV text: CRLF line ends, a final CRLF, optional BOM. */
export const toCsv = (rows: readonly (readonly CsvCell[])[], options: CsvOptions = {}): string => {
  const delimiter = options.delimiter ?? ",";
  const body = rows.map((row) => row.map((cell) => csvField(cell, options)).join(delimiter) + CRLF).join("");
  return options.bom === true ? BOM + body : body;
};

/** Integer cents as a decimal text: 2500 -> "25.00" (or "25,00" with decimalSeparator ","). */
export const formatCents = (cents: number, decimalSeparator: "." | "," = "."): string => {
  assertCents(cents, "cents", { min: -Number.MAX_SAFE_INTEGER });
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  return `${sign}${Math.floor(abs / 100)}${decimalSeparator}${(abs % 100).toString().padStart(2, "0")}`;
};
