# privacy

GDPR helpers: anonymise personal data while keeping accounting records, export one person's data as JSON, find data
past its retention date. Pure functions; you load and save the records. Hashing uses Web Crypto (SHA-256), so the
hash functions are async. Times are unix seconds.

```ts
import { anonymiseEmail, exportBundle, retentionCheck } from "@franzai/shopkit/privacy";
```

## Anonymise
- `anonymiseEmail(email)` - `deleted-<12 hex>@deleted.invalid`, same address (trimmed, lowercase) gives the same result.
- `anonymiseName(name)` - `deleted customer <12 hex>`.
- `hashPrefix(text)` - the 12 hex characters used above.
- `planAnonymisation({ personal: { name: "label", email: "email", phone: "blank", note: "null" }, keep: ["gross"] }, prefix)`
  - replacement per personal field; fails (`privacy.field_clash`) if a field is also in `keep`.
- `anonymiseRecord(record, plan)` - copy with personal fields replaced, all other fields untouched.

```ts
const plan = planAnonymisation({ personal: { email: "email" }, keep: ["gross"] }, await hashPrefix("a@b.at"));
anonymiseRecord({ email: "a@b.at", gross: 2500 }, plan); // { email: "deleted-...@deleted.invalid", gross: 2500 }
```

## Data export
- `exportBundle(sections, { subject, generatedAt, exclude? })` - `{ format: "data-export-v1", generated_at, subject,
  sections: { name: { count, records } } }`; `exclude` names fields (tokens, password hashes) removed everywhere.
- `exportBundleJson(bundle)` - pretty JSON text for download.

## Retention
- `deleteAfterDate(createdAt, { days })` - `createdAt + days`; `365 * 7` for 7 years.
- `isDueForDeletion({ id, deleteAfter }, now)` - true once `deleteAfter <= now`; `null` never.
- `retentionCheck(items, now)` - the due items, oldest first.
