const CRLF = "\r\n";
const BASE64_LINE = 76;
/** RFC 2047 caps an encoded word at 75 characters; 45 payload bytes give 60 base64 characters plus the wrapper. */
const WORD_BYTES = 45;
const FOLD_AT = 76;
const NON_ASCII = /[^\x20-\x7e]/;
const UTF8_CONTINUATION = 0b1000_0000;
const UTF8_CONTINUATION_MASK = 0b1100_0000;

const bytesToBase64 = (bytes: Uint8Array): string => {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
};

/** True when the text is printable ASCII only. */
export const isAscii = (value: string): boolean => !NON_ASCII.test(value);

/** Base64 of the UTF-8 text, wrapped at 76 characters with CRLF (RFC 2045 section 6.8). */
export const base64Body = (text: string): string => {
  const encoded = bytesToBase64(new TextEncoder().encode(text));
  const lines: string[] = [];
  for (let at = 0; at < encoded.length; at += BASE64_LINE) lines.push(encoded.slice(at, at + BASE64_LINE));
  return lines.join(CRLF);
};

/** Cuts UTF-8 bytes into chunks of at most `size` bytes that never split a character. */
const utf8Chunks = (bytes: Uint8Array, size: number): Uint8Array[] => {
  const chunks: Uint8Array[] = [];
  let start = 0;
  while (start < bytes.length) {
    let end = Math.min(start + size, bytes.length);
    while (end < bytes.length && end > start && ((bytes[end] ?? 0) & UTF8_CONTINUATION_MASK) === UTF8_CONTINUATION) {
      end -= 1;
    }
    chunks.push(bytes.slice(start, end));
    start = end;
  }
  return chunks;
};

/** RFC 2047 encoded words (UTF-8, B encoding) for header text with non-ASCII characters; ASCII passes unchanged. */
export const encodeHeaderText = (text: string): string => {
  if (isAscii(text)) return text;
  return utf8Chunks(new TextEncoder().encode(text), WORD_BYTES)
    .map((chunk) => `=?UTF-8?B?${bytesToBase64(chunk)}?=`).join(" ");
};

/** Display name for a From/To header: encoded word when non-ASCII, quoted string otherwise. */
export const formatMailbox = (address: string, name?: string): string => {
  if (name === undefined || name === "") return address;
  const display = isAscii(name) ? `"${name.replace(/(["\\])/g, "\\$1")}"` : encodeHeaderText(name);
  return `${display} <${address}>`;
};

/** Folds a header line at whitespace to about 76 characters (RFC 5322 section 2.2.3). */
export const foldHeader = (line: string): string => {
  if (line.length <= FOLD_AT) return line;
  const words = line.split(" ");
  const lines: string[] = [];
  let current = words[0] ?? "";
  for (const word of words.slice(1)) {
    if (current.length + 1 + word.length > FOLD_AT) {
      lines.push(current);
      current = ` ${word}`;
    } else {
      current += ` ${word}`;
    }
  }
  lines.push(current);
  return lines.join(CRLF);
};
