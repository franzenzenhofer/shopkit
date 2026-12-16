import { describe, expect, it } from "vitest";
import {
  AUSTRIAN_EXAMPLE_CHART, buildJournal, combineTotals, csvField, documentTotals, formatCents, isBalanced,
  journalCsvRows, journalPostings, toCsv, type ChartOfAccounts, type JournalDocument,
} from "../src/accounting/index.ts";

describe("hardening", () => {
  const code = (run: () => unknown): string => {
    try { run(); } catch (error) { return (error as { code?: string }).code ?? "other"; }
    return "none";
  };
  it("formatCents refuses non-integer cents", () => {
    expect(code(() => formatCents(12.5))).toBe("money_not_cents");
    expect(code(() => formatCents(Number.NaN))).toBe("money_not_cents");
  });
  it("buildJournal refuses a line where net + vat is not gross", () => {
    const doc: JournalDocument = { kind: "invoice", number: "R1", date: "2026-12-16", text: "x",
      lines: [{ category: "goods", vatRateBp: 2000, net: 1000, vat: 199, gross: 1200 }] };
    expect(code(() => buildJournal([doc]))).toBe("journal_line_unbalanced");
  });
  it("a category named like an Object member falls back to the fallback account", () => {
    const doc: JournalDocument = { kind: "invoice", number: "R1", date: "2026-12-16", text: "x",
      lines: [{ category: "constructor", vatRateBp: 2000, net: 1000, vat: 200, gross: 1200 }] };
    expect(buildJournal([doc])[0]?.contraAccount).toBe("4000");
  });
  it("documentTotals refuses fractional cents", () => {
    expect(code(() => documentTotals({ kind: "invoice", lines: [{ vatRateBp: 2000, net: 10.5, vat: 2, gross: 12.5 }] })))
      .toBe("money_not_cents");
  });
});

describe("csv", () => {
  it("quotes per RFC 4180 with CRLF", () => {
    expect(toCsv([["a", 'say "hi"', "x,y", "line\nbreak"], [1, null, undefined, true]])).toBe(
      'a,"say ""hi""","x,y","line\nbreak"\r\n1,,,true\r\n');
  });
  it("semicolon delimiter and BOM", () => {
    const text = toCsv([["a;b", "c"]], { delimiter: ";", bom: true });
    expect(text).toBe('\uFEFF"a;b";c\r\n');
  });
  it("neutralises formula injection by default but keeps plain numbers", () => {
    expect(csvField("=HYPERLINK(\"http://x\")")).toBe(`"'=HYPERLINK(""http://x"")"`);
    expect(csvField("+1+1")).toBe("'+1+1");
    expect(csvField("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(csvField("-5")).toBe("-5");
    expect(csvField("-5", { neutraliseFormulas: false })).toBe("-5");
    expect(csvField("=1+1", { neutraliseFormulas: false })).toBe("=1+1");
    expect(csvField(-1250)).toBe("-1250");
  });
  it("formatCents", () => {
    expect(formatCents(2500)).toBe("25.00");
    expect(formatCents(-5, ",")).toBe("-0,05");
    expect(formatCents(123456, ",")).toBe("1234,56");
  });
});

const invoice: JournalDocument = {
  kind: "invoice", number: "R-1", date: "2026-12-01", text: "Order 1",
  lines: [
    { category: "goods", vatRateBp: 2000, net: 2000, vat: 400, gross: 2400 },
    { category: "goods", vatRateBp: 1000, net: 1000, vat: 100, gross: 1100 },
    { category: "unknown", vatRateBp: 0, net: 500, vat: 0, gross: 500 },
    { category: "goods", vatRateBp: 2000, net: 0, vat: 0, gross: 0 },
  ],
};
const credit: JournalDocument = { ...invoice, kind: "credit_note", number: "G-1", lines: [
  { category: "goods", vatRateBp: 2000, net: -833, vat: -167, gross: -1000 }] };

describe("journal", () => {
  it("builds rows, skips empty lines, falls back to the fallback category", () => {
    const rows = buildJournal([invoice]);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({ account: "2800", contraAccount: "4000", side: "S", vatCode: "20", vatAccount: "3500" });
    expect(rows[2]).toMatchObject({ contraAccount: "4000", vatAccount: "", vatCode: "0" });
  });
  it("credit notes book on the other side and stay balanced", () => {
    const rows = buildJournal([invoice, credit]);
    expect(rows.at(-1)?.side).toBe("H");
    expect(rows.at(-1)?.gross).toBe(1000);
    expect(isBalanced(journalPostings(rows))).toBe(true);
  });
  it("isBalanced detects an unbalanced posting set", () => {
    expect(isBalanced([{ document: "x", account: "1", debit: 100, credit: 0 }])).toBe(false);
  });
  it("uses a custom chart of accounts", () => {
    const chart: ChartOfAccounts = { clearing: "1200", vat: "1776", revenue: { goods: "8400", service: "8300" },
      fallbackCategory: "goods", vatCodes: { 1900: "19" } };
    const rows = buildJournal([{ ...invoice, lines: [{ category: "service", vatRateBp: 1900, net: 100, vat: 19, gross: 119 }] }], chart);
    expect(rows[0]).toMatchObject({ account: "1200", contraAccount: "8300", vatAccount: "1776", vatCode: "19" });
    expect(AUSTRIAN_EXAMPLE_CHART.clearing).toBe("2800");
  });
  it("renders DATEV-like CSV with German decimals", () => {
    const csv = toCsv(journalCsvRows(buildJournal([invoice]), { currency: "EUR" }), { delimiter: ";", bom: true });
    const lines = csv.replace("\uFEFF", "").split("\r\n");
    expect(lines[0]).toContain("Umsatz (brutto);Soll/Haben;WKZ");
    expect(lines[1]).toBe("24,00;S;EUR;2800;4000;20;2026-12-01;R-1;Order 1;20,00;4,00;3500");
  });
});

describe("totals per VAT rate", () => {
  it("sums an invoice per rate, lowest rate first", () => {
    const t = documentTotals(invoice);
    expect(t.perRate.map((r) => r.vatRateBp)).toEqual([0, 1000, 2000]);
    expect(t).toMatchObject({ net: 3500, vat: 500, gross: 4000 });
  });
  it("credit notes are negative whatever the input sign", () => {
    expect(documentTotals(credit)).toMatchObject({ net: -833, vat: -167, gross: -1000 });
    expect(documentTotals({ kind: "credit_note", lines: [{ vatRateBp: 2000, net: 833, vat: 167, gross: 1000 }] }).gross).toBe(-1000);
  });
  it("combineTotals nets credit notes against invoices", () => {
    const t = combineTotals([invoice, credit]);
    expect(t.perRate.find((r) => r.vatRateBp === 2000)).toMatchObject({ net: 1167, vat: 233, gross: 1400 });
    expect(t.gross).toBe(3000);
  });
});
