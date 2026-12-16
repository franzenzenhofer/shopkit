import { describe, expect, it } from "vitest";
import {
  base64urlDecode, base64urlDecodeBytes, base64urlEncode, base64urlEncodeBytes, bytesToHex, hmacSha256Hex,
  randomToken, safeEqual, sha256Hex,
} from "../src/crypto/index.ts";
import { isKitError } from "../src/errors/index.ts";

describe("hardening", () => {
  it("safeEqual is false for non-string input instead of throwing", () => {
    expect(safeEqual("a", undefined as unknown as string)).toBe(false);
    expect(safeEqual(null as unknown as string, "a")).toBe(false);
  });
  it("hmac with an empty secret is a KitError", async () => {
    let code = "none";
    try { await hmacSha256Hex("", "x"); } catch (error) { code = isKitError(error) ? error.code : "other"; }
    expect(code).toBe("crypto_empty_secret");
  });
});

describe("sha256Hex (FIPS 180-2 vectors)", () => {
  it("hashes the empty string", async () => {
    expect(await sha256Hex("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  });
  it("hashes abc", async () => {
    expect(await sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
  it("hashes the 448-bit message", async () => {
    expect(await sha256Hex("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq"))
      .toBe("248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1");
  });
  it("hashes UTF-8 bytes and equals the byte input", async () => {
    expect(await sha256Hex("Grüße")).toBe(await sha256Hex(new TextEncoder().encode("Grüße")));
  });
});

describe("hmacSha256Hex (RFC 4231 vectors)", () => {
  it("test case 1", async () => {
    expect(await hmacSha256Hex(new Uint8Array(20).fill(0x0b), "Hi There"))
      .toBe("b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7");
  });
  it("test case 2", async () => {
    expect(await hmacSha256Hex("Jefe", "what do ya want for nothing?"))
      .toBe("5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843");
  });
  it("test case 6 (key longer than the block size)", async () => {
    expect(await hmacSha256Hex(new Uint8Array(131).fill(0xaa),
      "Test Using Larger Than Block-Size Key - Hash Key First"))
      .toBe("60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54");
  });
});

describe("safeEqual", () => {
  it("is true for equal strings and false for different ones", () => {
    expect(safeEqual("abc123", "abc123")).toBe(true);
    expect(safeEqual("abc123", "abc124")).toBe(false);
    expect(safeEqual("abc", "abcd")).toBe(false);
    expect(safeEqual("", "")).toBe(true);
  });
});

describe("base64url", () => {
  it("matches RFC 4648 vectors without padding", () => {
    expect(base64urlEncode("f")).toBe("Zg");
    expect(base64urlEncode("fo")).toBe("Zm8");
    expect(base64urlEncode("foob")).toBe("Zm9vYg");
    expect(base64urlEncode("foobar")).toBe("Zm9vYmFy");
  });
  it("uses the URL-safe alphabet", () => {
    expect(base64urlEncodeBytes(new Uint8Array([0xfb, 0xff, 0xbf]))).toBe("-_-_");
  });
  it("round-trips UTF-8 text and bytes", () => {
    expect(base64urlDecode(base64urlEncode("Grüße 日本 🚀"))).toBe("Grüße 日本 🚀");
    const bytes = Uint8Array.from({ length: 256 }, (_, i) => i);
    expect(base64urlDecodeBytes(base64urlEncodeBytes(bytes))).toEqual(bytes);
  });
  it("returns undefined for invalid input", () => {
    expect(base64urlDecode("a+b/")).toBeUndefined();
    expect(base64urlDecode("a")).toBeUndefined();
    expect(base64urlDecode("//8")).toBeUndefined();
    expect(base64urlDecode(base64urlEncodeBytes(new Uint8Array([0xff, 0xfe])))).toBeUndefined();
  });
});

describe("randomToken and bytesToHex", () => {
  it("makes 32 random bytes (43 characters) by default and unique tokens", () => {
    const a = randomToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(randomToken()).not.toBe(a);
  });
  it("honours the byte count", () => {
    expect(base64urlDecodeBytes(randomToken(16))?.length).toBe(16);
  });
  it("fails with a KitError for a bad length", () => {
    try {
      randomToken(0);
      expect.unreachable();
    } catch (error) {
      expect(isKitError(error) && error.code).toBe("crypto_bad_length");
    }
  });
  it("formats hex with leading zeros", () => {
    expect(bytesToHex(new Uint8Array([0, 15, 255]))).toBe("000fff");
  });
});
