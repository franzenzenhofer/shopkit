# crypto

Hashing, HMAC, constant-time compare, random tokens and base64url. Web Crypto only, runs in Node 20+, Workers, Deno
and browsers. Import: `@franzai/shopkit/crypto`.

## Exports
- `sha256Hex(input: string | Uint8Array): Promise<string>` - lower-case hex digest.
  `await sha256Hex("abc")` gives `"ba7816bf..."`.
- `hmacSha256Hex(secret, message): Promise<string>` - HMAC-SHA256 hex (text or bytes).
  `await hmacSha256Hex("Jefe", "what do ya want for nothing?")`.
- `safeEqual(a, b): boolean` - constant-time string compare. Always use it for signatures and tokens, never `===`.
- `randomToken(bytes = 32): string` - random bytes as base64url (no padding). `randomToken(16)` is 22 characters.
- `base64urlEncode(text)` / `base64urlDecode(value): string | undefined` - UTF-8 text, undefined when invalid.
- `base64urlEncodeBytes(bytes)` / `base64urlDecodeBytes(value): Uint8Array | undefined` - raw bytes.
- `bytesToHex(bytes): string` - lower-case hex.

Bad input to `randomToken` throws a `KitError` with code `crypto_bad_length`.
