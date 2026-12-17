/**
 * One error type for the whole kit. Every failure has a stable machine `code`, a human `message` and a `fix` that
 * says what to do next, so a person or a coding agent can act on it without reading kit source.
 */
export interface KitErrorInit {
  readonly code: string;
  readonly message: string;
  readonly fix: string;
  readonly status?: number;
  readonly details?: Readonly<Record<string, unknown>>;
  /** True when message and details are for you, not for visitors: `http.errorResponse` then hides them. */
  readonly internal?: boolean;
}

export class KitError extends Error {
  readonly code: string;
  readonly fix: string;
  readonly status: number;
  readonly details: Readonly<Record<string, unknown>>;
  readonly internal: boolean;

  constructor(init: KitErrorInit) {
    super(init.message);
    this.name = "KitError";
    this.code = init.code;
    this.fix = init.fix;
    this.status = init.status ?? 400;
    this.details = init.details ?? {};
    this.internal = init.internal ?? false;
  }

  /** Plain JSON shape for API answers: `{ error: { code, message, fix, details } }`. */
  toJSON(): { error: { code: string; message: string; fix: string; details: Readonly<Record<string, unknown>> } } {
    return { error: { code: this.code, message: this.message, fix: this.fix, details: this.details } };
  }
}

/** Throws a KitError. Use in pure functions when an input breaks a rule. */
export const fail = (init: KitErrorInit): never => {
  throw new KitError(init);
};

/** True for errors thrown by the kit. */
export const isKitError = (value: unknown): value is KitError => value instanceof KitError;
