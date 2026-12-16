import { describe, expect, it } from "vitest";
import { isKitError } from "../src/errors/index.ts";
import {
  checkCharacter, formatNumber, newId, nextNumber, normaliseCode, parseCode, randomChars, randomCode, READABLE_ALPHABET,
  verifyCode, type CounterStore,
} from "../src/codes/index.ts";

const sequence = (bytes: readonly number[]) => (length: number): Uint8Array =>
  Uint8Array.from({ length }, (_, i) => bytes[i % bytes.length] ?? 0);

const codeOf = (fn: () => unknown): string => {
  try { fn(); } catch (error) { return isKitError(error) ? error.code : "other"; }
  return "none";
};

describe("randomCode", () => {
  it("has the default shape and no ambiguous characters", () => {
    for (let i = 0; i < 200; i += 1) {
      const code = randomCode();
      expect(code).toMatch(/^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/);
      expect(code).not.toMatch(/[01OIL]/);
    }
  });
  it("supports prefix, groups and group size", () => {
    expect(randomCode({ prefix: "gift", groups: 2, groupSize: 5 })).toMatch(/^GIFT-[2-9A-Z]{5}-[2-9A-Z]{5}$/);
  });
  it("is repeatable with a given random source", () => {
    const random = sequence([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(randomCode({ random })).toBe(randomCode({ random }));
    expect(randomCode({ random, groups: 1, groupSize: 4 })).toBe("2345");
  });
  it("adds a valid check character", () => {
    for (let i = 0; i < 200; i += 1) {
      const code = randomCode({ prefix: "FS", checksum: true });
      expect(verifyCode(code, { prefix: "FS", checksum: true })).toBe(true);
    }
  });
  it("detects every single-character typo when a checksum is used", () => {
    const options = { checksum: true } as const;
    const code = randomCode(options);
    for (let i = 0; i < code.length; i += 1) {
      if (code[i] === "-") continue;
      for (const other of READABLE_ALPHABET) {
        if (other === code[i]) continue;
        expect(verifyCode(code.slice(0, i) + other + code.slice(i + 1), options)).toBe(false);
      }
    }
  });
  it("rejects a bad alphabet and an unusable random source", () => {
    expect(codeOf(() => randomCode({ alphabet: "AAB" }))).toBe("invalid_alphabet");
    expect(codeOf(() => randomChars("ABC", 5, sequence([255])))).toBe("random_source_unusable");
    expect(codeOf(() => randomCode({ groups: 0 }))).toBe("invalid_code_shape");
  });
  it("gives every character a fair chance", () => {
    const counts = new Map<string, number>();
    for (const char of randomChars("ABC", 30000)) counts.set(char, (counts.get(char) ?? 0) + 1);
    for (const count of counts.values()) expect(Math.abs(count - 10000)).toBeLessThan(600);
  });
});

describe("normaliseCode and parseCode", () => {
  it("ignores case, spaces and dashes", () => {
    expect(normaliseCode(" fs-ab23 cd45_ef67 ")).toBe("FSAB23CD45EF67");
  });
  it("returns the canonical spelling or undefined", () => {
    const options = { prefix: "FS" };
    expect(parseCode("fs ab23 cd45 ef67", options)).toBe("FS-AB23-CD45-EF67");
    expect(parseCode("FS-AB23-CD45", options)).toBeUndefined();
    expect(parseCode("XX-AB23-CD45-EF67", options)).toBeUndefined();
    expect(parseCode("FS-AB01-CD45-EF67", options)).toBeUndefined();
  });
  it("round-trips generated codes", () => {
    const code = randomCode({ prefix: "FS" });
    expect(parseCode(code.toLowerCase().replaceAll("-", " "), { prefix: "FS" })).toBe(code);
  });
  it("rejects characters outside the alphabet", () => {
    expect(codeOf(() => checkCharacter("2X", "0123456789"))).toBe("invalid_code_character");
  });
  it("computes the weighted check digit by hand-checked example", () => {
    expect(checkCharacter("12", "0123456789")).toBe("7");
  });
});

describe("newId and formatNumber", () => {
  it("builds prefixed ids that differ", () => {
    const a = newId("ord");
    expect(a).toMatch(/^ord_[0-9A-Za-z]{20}$/);
    expect(newId("ord")).not.toBe(a);
    expect(newId("cus", undefined, 8)).toMatch(/^cus_[0-9A-Za-z]{8}$/);
    expect(codeOf(() => newId("Bad_"))).toBe("invalid_id_prefix");
  });
  it("formats document numbers", () => {
    expect(formatNumber("INV", 2026, 1)).toBe("INV-2026-000001");
    expect(formatNumber("INV", 2026, 123456, 4)).toBe("INV-2026-123456");
    expect(codeOf(() => formatNumber("INV", 2026, -1))).toBe("invalid_number");
  });
});

describe("nextNumber", () => {
  const syncStore = (): CounterStore => {
    const map = new Map<string, number>();
    return { get: (key) => map.get(key), set: (key, value) => { map.set(key, value); } };
  };
  it("counts 1, 2, 3 per key", async () => {
    const store = syncStore();
    expect([await nextNumber(store, "inv"), await nextNumber(store, "inv"), await nextNumber(store, "inv")]).toEqual([1, 2, 3]);
    expect(await nextNumber(store, "ord")).toBe(1);
  });
  it("works with an async store", async () => {
    const map = new Map<string, number>([["inv", 41]]);
    const store: CounterStore = {
      get: async (key) => { await Promise.resolve(); return map.get(key); },
      set: async (key, value) => { await Promise.resolve(); map.set(key, value); },
    };
    expect(await nextNumber(store, "inv")).toBe(42);
    expect(map.get("inv")).toBe(42);
  });
  it("burns no number when storing fails", async () => {
    const map = new Map<string, number>([["inv", 5]]);
    let failNext = true;
    const store: CounterStore = { get: (key) => map.get(key), set: (key, value) => {
      if (failNext) { failNext = false; throw new Error("disk full"); }
      map.set(key, value);
    } };
    await expect(nextNumber(store, "inv")).rejects.toThrow("disk full");
    expect(await nextNumber(store, "inv")).toBe(6);
  });
  it("refuses a corrupt stored value", async () => {
    const store: CounterStore = { get: () => 1.5, set: () => undefined };
    await expect(nextNumber(store, "inv")).rejects.toMatchObject({ code: "counter_corrupt" });
  });
});
