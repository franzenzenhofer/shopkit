import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, basename, resolve } from "node:path";

const LINE = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/;

const unquote = (value: string): string => {
  const quoted = /^(["'])(.*)\1$/.exec(value);
  return quoted === null ? value : (quoted[2] as string);
};

/** Reads KEY=value lines (comments and blank lines ignored). A missing file is an empty map. */
export const readEnvFile = (path: string): Readonly<Record<string, string>> => {
  if (!existsSync(path)) return {};
  const values: Record<string, string> = {};
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const match = LINE.exec(line);
    if (match !== null && !line.trim().startsWith("#")) values[match[1] as string] = unquote(match[2] as string);
  }
  return values;
};

/** Keys of `entries` that already have a non-empty value in the file. */
export const existingKeys = (path: string, entries: Readonly<Record<string, string>>): readonly string[] => {
  const current = readEnvFile(path);
  return Object.keys(entries).filter((key) => (current[key] ?? "") !== "");
};

/** Appends KEY=value lines, creating the file (mode 600) when needed. Never rewrites existing lines. */
export const appendEnv = (path: string, entries: Readonly<Record<string, string>>): void => {
  const existing = existsSync(path) ? readFileSync(path, "utf8") : "";
  const lead = existing === "" || existing.endsWith("\n") ? "" : "\n";
  const body = Object.entries(entries).map(([key, value]) => `${key}=${value}\n`).join("");
  appendFileSync(path, `${lead}${body}`, { mode: 0o600 });
};

/** True when git ignores the file; false when it does not, null when git is unavailable or the folder is no repo. */
export const isGitIgnored = (path: string): boolean | null => {
  const absolute = resolve(path);
  try {
    execFileSync("git", ["check-ignore", "-q", basename(absolute)], { cwd: dirname(absolute), stdio: "ignore" });
    return true;
  } catch (cause) {
    const status = (cause as { status?: number }).status;
    return status === 1 ? false : null;
  }
};
