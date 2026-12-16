import { describe, expect, it } from "vitest";
import {
  anonymiseEmail, anonymiseName, anonymiseRecord, deleteAfterDate, exportBundle, exportBundleJson, hashPrefix,
  isDueForDeletion, planAnonymisation, retentionCheck,
} from "../src/privacy/index.ts";

describe("anonymise", () => {
  it("hashes with SHA-256 (known vector)", async () => {
    expect(await hashPrefix("abc")).toBe("ba7816bf8f01");
  });
  it("email is stable, case-insensitive, unique and undeliverable", async () => {
    const a = await anonymiseEmail("Anna@Example.com ");
    expect(a).toBe(await anonymiseEmail("anna@example.com"));
    expect(a).toMatch(/^deleted-[0-9a-f]{12}@deleted\.invalid$/);
    expect(a).not.toBe(await anonymiseEmail("bob@example.com"));
  });
  it("name becomes a label", async () => {
    expect(await anonymiseName("Anna Muster")).toMatch(/^deleted customer [0-9a-f]{12}$/);
  });
  it("plans and applies replacement, keeping accounting fields", () => {
    const plan = planAnonymisation({ personal: { name: "label", email: "email", phone: "blank", note: "null" },
      keep: ["gross", "number"] }, "abc123");
    const out = anonymiseRecord({ name: "Anna", email: "a@b.at", phone: "1", note: "x", gross: 2500, number: "R-1" }, plan);
    expect(out).toEqual({ name: "deleted customer abc123", email: "deleted-abc123@deleted.invalid", phone: "", note: null,
      gross: 2500, number: "R-1" });
  });
  it("does not add personal fields a record does not have", () => {
    const plan = planAnonymisation({ personal: { name: "label", phone: "blank" }, keep: [] }, "x");
    expect(anonymiseRecord({ name: "A" }, plan)).toEqual({ name: "deleted customer x" });
  });
  it("fails when a field is personal and kept", () => {
    expect(() => planAnonymisation({ personal: { name: "label" }, keep: ["name"] }, "x")).toThrow(/both personal and kept/);
  });
});

describe("exportBundle", () => {
  it("bundles sections with counts and strips excluded fields", () => {
    const bundle = exportBundle(
      { orders: [{ id: "o1", gross: 100, token: "secret" }, { id: "o2", gross: 200, token: "s2" }], addresses: [] },
      { subject: { email: "a@b.at", passwordHash: "zzz" }, generatedAt: 1_800_000_000, exclude: ["token", "passwordHash"] });
    expect(bundle.format).toBe("data-export-v1");
    expect(bundle.generated_at).toBe("2027-01-15T08:00:00.000Z");
    expect(bundle.subject).toEqual({ email: "a@b.at" });
    expect(bundle.sections.orders).toEqual({ count: 2, records: [{ id: "o1", gross: 100 }, { id: "o2", gross: 200 }] });
    expect(bundle.sections.addresses?.count).toBe(0);
    expect(JSON.parse(exportBundleJson(bundle))).toEqual(bundle);
  });
});

describe("retention", () => {
  it("computes deleteAfter and checks due items", () => {
    const created = 1_700_000_000;
    const after = deleteAfterDate(created, { days: 365 * 7 });
    expect(after).toBe(created + 365 * 7 * 86_400);
    expect(isDueForDeletion({ id: "a", deleteAfter: after }, after - 1)).toBe(false);
    expect(isDueForDeletion({ id: "a", deleteAfter: after }, after)).toBe(true);
    const due = retentionCheck([{ id: "b", deleteAfter: 20 }, { id: "n", deleteAfter: null },
      { id: "a", deleteAfter: 10 }, { id: "c", deleteAfter: 999 }], 100);
    expect(due.map((i) => i.id)).toEqual(["a", "b"]);
  });
  it("rejects negative retention", () => {
    expect(() => deleteAfterDate(0, { days: -1 })).toThrow(/retention days/);
  });
});
