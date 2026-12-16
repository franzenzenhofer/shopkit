import { fail } from "../errors/index.ts";
import { assertCents, type Cents } from "../money/index.ts";

/** Longest QR payload the guideline allows, in bytes. */
export const EPC_MAX_PAYLOAD_BYTES = 331;
const MAX_NAME = 70;
const MAX_IBAN = 34;
const MAX_REFERENCE = 35;
const MAX_TEXT = 140;
const MAX_AMOUNT_CENTS = 99_999_999_999;

export interface EpcQrInput {
  /** Name of the beneficiary, 1 to 70 characters. */
  readonly name: string;
  /** IBAN; spaces and case are normalised, the check digits are verified. */
  readonly iban: string;
  /** BIC (8 or 11 characters). Optional in version 2 (default), required in version 1. */
  readonly bic?: string;
  /** EUR amount in cents, 1 to 99,999,999,999. */
  readonly amount: Cents;
  /** Structured creditor reference, up to 35 characters ("RF18539007547034"). Use this OR `text`. */
  readonly reference?: string;
  /** Unstructured remittance text, up to 140 characters. Use this OR `reference`. */
  readonly text?: string;
  /** Guideline version: 2 (default, BIC optional) or 1 (BIC required). */
  readonly version?: 1 | 2;
}

const bad = (field: string, message: string, fix: string): never =>
  fail({ code: "epc_invalid", message: `${field}: ${message}`, fix, details: { field } });

const ibanRemainder = (iban: string): number => {
  const moved = iban.slice(4) + iban.slice(0, 4);
  const digits = [...moved].map((char) => (/[A-Z]/.test(char) ? String(char.charCodeAt(0) - 55) : char)).join("");
  return [...digits].reduce((rest, digit) => (rest * 10 + Number(digit)) % 97, 0);
};

/** Upper-case IBAN without spaces; throws `epc_invalid` when the shape or the mod-97 check fails. */
export const normaliseIban = (iban: string): string => {
  const clean = iban.replace(/\s+/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{1,30}$/.test(clean) || clean.length > MAX_IBAN || ibanRemainder(clean) !== 1) {
    bad("iban", `"${iban}" is not a valid IBAN.`, "Pass the IBAN, e.g. DE71110220330123456789.");
  }
  return clean;
};

const oneLine = (field: string, value: string, max: number): string => {
  if (value.length === 0 || value.length > max || /[\r\n]/.test(value)) {
    bad(field, `must be 1 to ${max} characters on one line.`, `Shorten ${field} to at most ${max} characters.`);
  }
  return value;
};

const amountText = (amount: Cents): string => {
  assertCents(amount, "amount");
  if (amount < 1 || amount > MAX_AMOUNT_CENTS) bad("amount", "must be 0.01 to 999999999.99 EUR.", "Pass 1 to 99999999999 cents.");
  return `EUR${Math.floor(amount / 100)}.${String(amount % 100).padStart(2, "0")}`;
};

const bicText = (bic: string | undefined, version: 1 | 2): string => {
  if (bic === undefined || bic === "") {
    if (version === 1) bad("bic", "is required in version 1.", "Pass the BIC or use version 2.");
    return "";
  }
  const clean = bic.replace(/\s+/g, "").toUpperCase();
  if (!/^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(clean)) bad("bic", `"${bic}" is not a BIC of 8 or 11 characters.`, "Pass e.g. BHBLDEHHXXX.");
  return clean;
};

/**
 * Payload string of the EPC069-12 "BCD" SEPA credit transfer QR code (service tag BCD, identification SCT, character
 * set UTF-8, EUR). Give it to any QR encoder with error correction level M. Throws `epc_invalid` on a wrong or too
 * long field and when the payload would exceed 331 bytes.
 */
export const epcQrPayload = (input: EpcQrInput): string => {
  const version = input.version ?? 2;
  if (input.reference !== undefined && input.text !== undefined) {
    bad("reference", "reference and text cannot both be set.", "Pass either a structured reference or free text.");
  }
  const fields = ["BCD", `00${version}`, "1", "SCT", bicText(input.bic, version), oneLine("name", input.name, MAX_NAME),
    normaliseIban(input.iban), amountText(input.amount), "",
    input.reference === undefined ? "" : oneLine("reference", input.reference, MAX_REFERENCE),
    input.text === undefined ? "" : oneLine("text", input.text, MAX_TEXT)];
  while (fields[fields.length - 1] === "") fields.pop();
  const payload = fields.join("\n");
  const bytes = new TextEncoder().encode(payload).length;
  if (bytes > EPC_MAX_PAYLOAD_BYTES) bad("payload", `is ${bytes} bytes, the limit is ${EPC_MAX_PAYLOAD_BYTES}.`, "Shorten name or text.");
  return payload;
};
