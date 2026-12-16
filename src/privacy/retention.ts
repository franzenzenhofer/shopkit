import { fail } from "../errors/index.ts";

const SECONDS_PER_DAY = 86_400;

/** Anything with a `deleteAfter` time (unix seconds). Null means "keep for now". */
export interface RetainedItem {
  readonly id: string;
  readonly deleteAfter: number | null;
}

/** The unix time after which data created at `createdAt` may be deleted: `years`/`days` of retention. */
export const deleteAfterDate = (createdAt: number, retention: { readonly days: number }): number => {
  if (!Number.isInteger(retention.days) || retention.days < 0) {
    return fail({ code: "privacy.bad_retention", message: `retention days must be an integer >= 0, got ${retention.days}`,
      fix: "Pass a whole number of days, e.g. 365 * 7 for a 7 year tax retention." });
  }
  return createdAt + retention.days * SECONDS_PER_DAY;
};

/** True when the item's deleteAfter time has passed at `now`. Items without a deleteAfter are never due. */
export const isDueForDeletion = (item: RetainedItem, now: number): boolean =>
  item.deleteAfter !== null && item.deleteAfter <= now;

/** The items that may be deleted now, oldest deleteAfter first. */
export const retentionCheck = (items: readonly RetainedItem[], now: number): readonly RetainedItem[] =>
  items.filter((item) => isDueForDeletion(item, now))
    .sort((a, b) => (a.deleteAfter ?? 0) - (b.deleteAfter ?? 0) || a.id.localeCompare(b.id));
