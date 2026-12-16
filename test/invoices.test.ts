import { describe, expect, it } from "vitest";
import { isKitError } from "../src/errors/index.ts";
import {
  buildCreditNote, buildInvoice, checkInvoice, epcQrPayload, invoiceRuleSet, invoiceText, normaliseIban,
  type BuildInvoiceInput,
} from "../src/invoices/index.ts";

const codeOf = (run: () => unknown): string => {
  try {
    run();
  } catch (error) {
    if (isKitError(error)) return error.code;
    throw error;
  }
  return "no error";
};

const seller = { name: "Example Shop GmbH", address: "Musterweg 1\n1010 Wien\nAustria", vatId: "ATU12345678" };
const buyer = { name: "Erika Beispiel", address: "Testgasse 5\n8010 Graz\nAustria" };

const base: BuildInvoiceInput = {
  seller, buyer, issueDate: "2026-03-02", deliveryDate: "2026-03-01", number: "INV-2026-000001", currency: "EUR",
  lines: [
    { description: "Tea set", quantity: 2, unitGross: 5990, rateBp: 2000 },
    { description: "Book", quantity: 1, unitGross: 1990, rateBp: 1000 },
  ],
};

describe("buildInvoice", () => {
  const invoice = buildInvoice(base);

  it("splits every line and sums per rate", () => {
    expect(invoice.lines[0]).toMatchObject({ id: "1", gross: 11_980, net: 9983, vat: 1997 });
    expect(invoice.lines[1]).toMatchObject({ id: "2", gross: 1990, net: 1809, vat: 181 });
    expect(invoice.rates).toEqual([
      { rateBp: 1000, gross: 1990, net: 1809, vat: 181 },
      { rateBp: 2000, gross: 11_980, net: 9983, vat: 1997 },
    ]);
    expect(invoice.totals).toEqual({ gross: 13_970, net: 11_792, vat: 2178 });
  });

  it("rejects bad input with kit errors", () => {
    expect(codeOf(() => buildInvoice({ ...base, lines: [] }))).toBe("invoice_no_lines");
    expect(codeOf(() => buildInvoice({ ...base, issueDate: "2026-02-30" }))).toBe("invoice_bad_date");
    expect(codeOf(() => buildInvoice({ ...base, lines: [{ description: "x", quantity: 0, unitGross: 100, rateBp: 2000 }] })))
      .toBe("invoice_bad_quantity");
    expect(codeOf(() => buildInvoice({ ...base, lines: [{ description: "x", quantity: 1, unitGross: 1.5, rateBp: 2000 }] })))
      .toBe("money_not_cents");
  });
});

describe("checkInvoice", () => {
  it("passes a complete full invoice above EUR 400", () => {
    const big = buildInvoice({ ...base, lines: [{ description: "Desk", quantity: 1, unitGross: 45_000, rateBp: 2000 }] });
    expect(invoiceRuleSet(big)).toBe("full");
    expect(checkInvoice(big)).toEqual([]);
  });

  it("lists every missing full-invoice field", () => {
    const big = buildInvoice({ ...base, seller: { name: "", address: "" }, buyer: undefined, deliveryDate: "2026-03-01", number: " ",
      lines: [{ description: "Desk", quantity: 1, unitGross: 45_000, rateBp: 0 }] });
    const fields = checkInvoice(big).map((entry) => entry.field).sort();
    expect(fields).toEqual(["buyer", "lines[0].exemptionNote", "number", "seller.address", "seller.name", "seller.vatId"]);
    expect(checkInvoice(big).every((entry) => entry.rule.startsWith("UStG 1994 section 11"))).toBe(true);
  });

  it("accepts the simplified invoice up to EUR 400 without buyer and seller UID", () => {
    const small = buildInvoice({ ...base, buyer: undefined, seller: { name: "Example Shop GmbH", address: "Musterweg 1, 1010 Wien" },
      lines: [{ description: "Tea", quantity: 1, unitGross: 40_000, rateBp: 2000 }] });
    expect(invoiceRuleSet(small)).toBe("small");
    expect(checkInvoice(small)).toEqual([]);
    const over = buildInvoice({ ...base, buyer: undefined, lines: [{ description: "Tea", quantity: 1, unitGross: 40_001, rateBp: 2000 }] });
    expect(invoiceRuleSet(over)).toBe("full");
    expect(checkInvoice(over).map((entry) => entry.field)).toEqual(["buyer"]);
  });

  it("asks for the buyer UID above EUR 10,000 for business buyers and for reverse charge", () => {
    const line = [{ description: "Machine", quantity: 1, unitGross: 1_000_001, rateBp: 2000 }];
    const noId = buildInvoice({ ...base, buyer: { ...buyer, isBusiness: true }, lines: line });
    expect(checkInvoice(noId).map((entry) => entry.field)).toEqual(["buyer.vatId"]);
    const withId = buildInvoice({ ...base, buyer: { ...buyer, isBusiness: true, vatId: "DE123456789" }, lines: line });
    expect(checkInvoice(withId)).toEqual([]);
    const reverse = buildInvoice({ ...base, reverseCharge: true, lines: [{ description: "Service", quantity: 1, unitGross: 50_000, rateBp: 0 }] });
    expect(checkInvoice(reverse).map((entry) => entry.field)).toEqual(["buyer.vatId"]);
  });

  it("requires the VAT in EUR for other currencies and a date", () => {
    const usd = buildInvoice({ ...base, currency: "USD", lines: [{ description: "Desk", quantity: 1, unitGross: 45_000, rateBp: 2000 }] });
    expect(checkInvoice(usd).map((entry) => entry.field)).toEqual(["vatTotalEur"]);
    expect(checkInvoice({ ...usd, vatTotalEur: 6900 })).toEqual([]);
    expect(checkInvoice({ ...usd, vatTotalEur: 6900, deliveryDate: { from: "2026-03-05", to: "2026-03-01" } }).map((entry) => entry.field))
      .toEqual(["deliveryDate"]);
  });

  it("treats the small business exemption as a simplified invoice", () => {
    const exempt = buildInvoice({ ...base, seller: { ...seller, vatId: undefined, smallBusinessExemption: true }, buyer: undefined,
      lines: [{ description: "Desk", quantity: 1, unitGross: 90_000, rateBp: 0, exemptionNote: "Kleinunternehmer, section 6(1) Z 27 UStG" }] });
    expect(invoiceRuleSet(exempt)).toBe("small");
    expect(checkInvoice(exempt)).toEqual([]);
  });
});

describe("buildCreditNote", () => {
  const invoice = buildInvoice(base);

  it("credits an amount proportionally with VAT at each line rate", () => {
    const note = buildCreditNote(invoice, { number: "CN-2026-000001", issueDate: "2026-03-10", amount: 5000 });
    expect(note.kind).toBe("credit_note");
    expect(note.creditedInvoiceNumber).toBe("INV-2026-000001");
    expect(note.lines.map((line) => line.gross)).toEqual([-4288, -712]);
    expect(note.totals.gross).toBe(-5000);
    expect(note.totals.net + note.totals.vat).toBe(-5000);
    expect(checkInvoice(note)).toEqual([]);
  });

  it("credits chosen lines, and rejects too much", () => {
    const note = buildCreditNote(invoice, { number: "CN-2", issueDate: "2026-03-10", lines: [{ id: "2", gross: 1990 }] });
    expect(note.lines).toHaveLength(1);
    expect(note.totals).toEqual({ gross: -1990, net: -1809, vat: -181 });
    expect(codeOf(() => buildCreditNote(invoice, { number: "CN-3", issueDate: "2026-03-10", lines: [{ id: "2", gross: 1991 }] })))
      .toBe("invoice_credit_line");
    expect(codeOf(() => buildCreditNote(invoice, { number: "CN-4", issueDate: "2026-03-10", amount: 13_971 }))).toBe("tax_credit_amount");
    expect(codeOf(() => buildCreditNote(note, { number: "CN-5", issueDate: "2026-03-10", amount: 1 }))).toBe("invoice_credit_of_credit");
  });
});

describe("invoiceText", () => {
  it("renders German and English plain text without HTML", () => {
    const invoice = buildInvoice(base);
    const de = invoiceText(invoice);
    expect(de).toContain("Rechnung Nummer INV-2026-000001");
    expect(de).toContain("2 x Tea set  59,90 EUR  20 %  = 119,80 EUR");
    expect(de).toContain("Gesamt: 139,70 EUR");
    expect(de).toContain("UID: ATU12345678");
    const en = invoiceText(invoice, { locale: "en-GB" });
    expect(en).toContain("Invoice Number INV-2026-000001");
    expect(en).toContain("Total: 139.70 EUR");
    expect(de + en).not.toMatch(/<[a-z/]/i);
  });
});

describe("epcQrPayload", () => {
  const name = "Max Mustermänn";

  it("builds the EPC069-12 version 1 example (official layout, name changed)", () => {
    const payload = epcQrPayload({ version: 1, bic: "BHBLDEHHXXX", name, iban: "DE71110220330123456789", amount: 1230, reference: "RF18539007547034" });
    expect(payload).toBe(["BCD", "001", "1", "SCT", "BHBLDEHHXXX", name, "DE71110220330123456789", "EUR12.30", "", "RF18539007547034"].join("\n"));
    expect(payload.split("\n")).toHaveLength(10);
    expect(new TextEncoder().encode(payload).length).toBe(payload.length + 1);
  });

  it("builds the EPC069-12 version 2 example with empty BIC and text", () => {
    const payload = epcQrPayload({ name: "François D'Alsace S.A.", iban: "FR1420041010050500013M02606", amount: 1230, text: "Client:Marie Louise La Lune" });
    expect(payload).toBe(["BCD", "002", "1", "SCT", "", "François D'Alsace S.A.", "FR1420041010050500013M02606", "EUR12.30", "", "", "Client:Marie Louise La Lune"].join("\n"));
    expect(payload.length).toBe(104);
  });

  it("normalises the IBAN and enforces the limits", () => {
    expect(normaliseIban("de71 1102 2033 0123 4567 89")).toBe("DE71110220330123456789");
    const ok = { name, iban: "DE71110220330123456789", amount: 100 };
    expect(codeOf(() => epcQrPayload({ ...ok, iban: "DE71110220330123456780" }))).toBe("epc_invalid");
    expect(codeOf(() => epcQrPayload({ ...ok, name: "x".repeat(71) }))).toBe("epc_invalid");
    expect(codeOf(() => epcQrPayload({ ...ok, reference: "R".repeat(36) }))).toBe("epc_invalid");
    expect(codeOf(() => epcQrPayload({ ...ok, text: "t".repeat(141) }))).toBe("epc_invalid");
    expect(codeOf(() => epcQrPayload({ ...ok, text: "a", reference: "b" }))).toBe("epc_invalid");
    expect(codeOf(() => epcQrPayload({ ...ok, amount: 0 }))).toBe("epc_invalid");
    expect(codeOf(() => epcQrPayload({ ...ok, amount: 100_000_000_000 }))).toBe("epc_invalid");
    expect(codeOf(() => epcQrPayload({ ...ok, version: 1 }))).toBe("epc_invalid");
    expect(codeOf(() => epcQrPayload({ ...ok, bic: "BAD" }))).toBe("epc_invalid");
    expect(codeOf(() => epcQrPayload({ ...ok, name: "ä".repeat(70), text: "ä".repeat(140) }))).toBe("epc_invalid");
  });
});
