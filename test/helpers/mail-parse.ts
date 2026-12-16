export interface Parsed {
  readonly headers: Map<string, string>;
  readonly parts: Map<string, string>;
}

export const decodeWords = (text: string): string =>
  text.replace(/(\?=)\s+(?==\?UTF-8)/g, "$1").replace(/=\?UTF-8\?B\?([^?]+)\?=/g, (_m, b64: string) => Buffer.from(b64, "base64").toString("utf8"));

/** Minimal independent parser of what buildRawMessage writes. */
export const parse = (raw: string): Parsed => {
  const [head = "", ...rest] = raw.split("\r\n\r\n");
  const headers = new Map<string, string>();
  for (const line of head.replace(/\r\n[ \t]+/g, " ").split("\r\n")) {
    const at = line.indexOf(": ");
    headers.set(line.slice(0, at).toLowerCase(), line.slice(at + 2));
  }
  const boundary = /boundary="([^"]+)"/.exec(headers.get("content-type") ?? "")?.[1] ?? "";
  const parts = new Map<string, string>();
  for (const chunk of rest.join("\r\n\r\n").split(`--${boundary}`).slice(1, -1)) {
    const [partHead = "", body = ""] = chunk.trim().split("\r\n\r\n");
    const type = /Content-Type: ([^;]+)/.exec(partHead)?.[1] ?? "";
    parts.set(type, Buffer.from(body.replace(/\r\n/g, ""), "base64").toString("utf8"));
  }
  return { headers, parts };
};

export const baseInput = {
  from: { address: "shop@example.org", name: "Café Müller" } as { address: string; name?: string },
  to: "anna@example.com",
  subject: "Bestellung Nr. 42 für Jürgen - Grüße aus Wien",
  text: "Hallo Jürgen, danke!\nGrüße",
  html: "<p>Hallo <b>Jürgen</b>, danke!</p>",
  messageId: "<abc@example.org>",
  date: new Date("2026-12-16T19:44:06Z"),
  boundary: "=_test_boundary",
};
