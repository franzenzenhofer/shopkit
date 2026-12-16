/** The result shape every checkout validator returns. Validators never throw on bad user input. */
export interface FieldError {
  /** Stable machine code such as `checkout_email_invalid`. */
  readonly code: string;
  readonly message: string;
  /** What the person (or the UI) should do to make the value valid. */
  readonly fix: string;
}

export interface FormError extends FieldError {
  /** Per-field errors keyed by the field name or dotted path ("address.postcode"). */
  readonly fields?: Readonly<Record<string, FieldError>>;
}

export type Validation<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: FormError };

export const valid = <T>(value: T): Validation<T> => ({ ok: true, value });

export const invalid = (code: string, message: string, fix: string): Validation<never> =>
  ({ ok: false, error: { code, message, fix } });

/** A text input is trimmed; anything that is not a string is rejected by the caller with `notText`. */
export const notText = (label: string): Validation<never> =>
  invalid("checkout_not_text", `${label} must be text.`, `Send ${label} as a string.`);

/** Squeezes all whitespace runs to one space and trims. */
export const tidy = (text: string): string => text.replace(/\s+/g, " ").trim();
