import { isKitError } from "../errors/index.ts";
import type { DocStore, Versioned } from "./types.ts";

export interface RetryOptions {
  /** Total tries including the first. Default 5. */
  readonly attempts?: number;
}

export const DEFAULT_ATTEMPTS = 5;

/**
 * Read-modify-write with automatic retry on `store_conflict`. `change` must be pure (it can run several times):
 * it gets the current document (`undefined` when missing) and returns the new one.
 */
export const update = async <T>(
  store: DocStore<T>, id: string, change: (current: T | undefined) => T, options: RetryOptions = {},
): Promise<Versioned<T>> => {
  const attempts = options.attempts ?? DEFAULT_ATTEMPTS;
  for (let attempt = 1; ; attempt += 1) {
    const current = await store.get(id);
    try {
      return await store.put(id, change(current?.doc), { expectedVersion: current?.version ?? 0 });
    } catch (error) {
      const retryable = isKitError(error) && error.code === "store_conflict";
      if (!retryable || attempt >= attempts) throw error;
    }
  }
};

export interface RetryingStore<T> {
  readonly store: DocStore<T>;
  update(id: string, change: (current: T | undefined) => T): Promise<Versioned<T>>;
}

/** Binds a store and retry options: `withRetry(store).update(id, fn)`. */
export const withRetry = <T>(store: DocStore<T>, options: RetryOptions = {}): RetryingStore<T> => ({
  store,
  update: (id, change) => update(store, id, change, options),
});
