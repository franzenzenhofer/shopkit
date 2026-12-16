# accounting

CSV export for spreadsheets and accountants, a booking journal with a configurable chart of accounts, and totals per
VAT rate. Money is integer cents, VAT rates are basis points (2000 = 20 %). Pure functions, no I/O.

```ts
import { toCsv, formatCents, buildJournal, journalPostings, isBalanced, documentTotals } from "@franzai/shopkit/accounting";
```

## CSV
- `toCsv(rows, { delimiter?, bom?, neutraliseFormulas? })` - RFC 4180: CRLF, quotes doubled, fields with delimiter,
  quote or line break quoted. Delimiter `,` `;` or tab. `bom: true` for German Excel. Text cells starting with
  `= + - @` (not plain numbers) get a leading `'` so a spreadsheet never runs them (on by default, `false` turns off).
- `csvField(cell, options?)` - one field.
- `formatCents(cents, "." | ",")` - `formatCents(2500, ",")` is `"25,00"`.

```ts
toCsv([["name", "total"], ["Anna", formatCents(2500, ",")]], { delimiter: ";", bom: true });
```

## Journal
- `ChartOfAccounts` - `{ clearing, vat, revenue: {category: account}, fallbackCategory, vatCodes: {bp: code} }`.
- `AUSTRIAN_EXAMPLE_CHART` - example data only (2800 clearing, 3500 VAT, 4000 revenue); pass your own.
- `buildJournal(documents, chart?)` - invoices (`S`, debit) and credit notes (`H`) to one booking row per non-empty line.
- `journalPostings(rows)` - debit/credit postings per account; `isBalanced(postings)` is true when debits equal credits.
- `journalCsvRows(rows, { currency?, decimalSeparator? })` - DATEV-like rows for `toCsv`.

```ts
const rows = buildJournal([{ kind: "invoice", number: "R-1", date: "2026-12-01", text: "Order 1",
  lines: [{ category: "goods", vatRateBp: 2000, net: 2000, vat: 400, gross: 2400 }] }]);
isBalanced(journalPostings(rows)); // true
```

## Totals
- `documentTotals({ kind, lines })` - per VAT rate (lowest first) plus overall net/vat/gross; credit notes come out
  negative, whatever the sign of the input lines.
- `combineTotals(documents)` - several documents (e.g. a month) netted into one per-rate report.
