import type { PlainRecord } from "./anonymise.ts";

export interface ExportOptions {
  /** The person the export is about (id, email, name). */
  readonly subject: PlainRecord;
  /** Unix seconds. */
  readonly generatedAt: number;
  /** Field names that never leave the system (tokens, secrets, hashes), removed from every record at every depth. */
  readonly exclude?: readonly string[];
}

export interface ExportBundle {
  readonly format: "data-export-v1";
  readonly generated_at: string;
  readonly subject: PlainRecord;
  readonly sections: Readonly<Record<string, { readonly count: number; readonly records: readonly PlainRecord[] }>>;
}

/** Removes the excluded names at every depth, in any upper or lower case. */
const stripValue = (value: unknown, exclude: ReadonlySet<string>): unknown => {
  if (Array.isArray(value)) return value.map((item) => stripValue(item, exclude));
  if (typeof value !== "object" || value === null || value instanceof Date) return value;
  return Object.fromEntries(Object.entries(value).filter(([field]) => !exclude.has(field.toLowerCase()))
    .map(([field, child]) => [field, stripValue(child, exclude)]));
};

const strip = (record: PlainRecord, exclude: ReadonlySet<string>): PlainRecord => stripValue(record, exclude) as PlainRecord;

/** A GDPR-style export of one person's data: the subject plus named sections of records, with counts. */
export const exportBundle = (sections: Readonly<Record<string, readonly PlainRecord[]>>,
  options: ExportOptions): ExportBundle => {
  const exclude = new Set((options.exclude ?? []).map((field) => field.toLowerCase()));
  return {
    format: "data-export-v1",
    generated_at: new Date(options.generatedAt * 1000).toISOString(),
    subject: strip(options.subject, exclude),
    sections: Object.fromEntries(Object.entries(sections).map(([name, records]) =>
      [name, { count: records.length, records: records.map((record) => strip(record, exclude)) }])),
  };
};

/** The bundle as pretty JSON text, ready to download. */
export const exportBundleJson = (bundle: ExportBundle): string => JSON.stringify(bundle, null, 2);
