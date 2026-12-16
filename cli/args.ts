/** Hand-written argument parsing: `command --flag value --switch`. No dependencies. */
export interface ParsedArgs {
  readonly command: string | undefined;
  readonly flags: Readonly<Record<string, string>>;
}

export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UsageError";
  }
}

/** Parses `argv` (without node and script). Every flag takes exactly one value: `--name "My Shop"` or `--name=x`. */
export const parseArgs = (argv: readonly string[], allowed: readonly string[]): ParsedArgs => {
  const flags: Record<string, string> = {};
  let command: string | undefined;
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index] as string;
    if (!token.startsWith("--")) {
      if (command !== undefined) throw new UsageError(`Unexpected argument "${token}".`);
      command = token;
      continue;
    }
    const equals = token.indexOf("=");
    const name = token.slice(2, equals === -1 ? undefined : equals);
    if (!allowed.includes(name)) throw new UsageError(`Unknown flag --${name}. Allowed: ${allowed.map((f) => `--${f}`).join(", ")}.`);
    const value = equals === -1 ? argv[index + 1] : token.slice(equals + 1);
    if (value === undefined || (equals === -1 && value.startsWith("--"))) throw new UsageError(`Flag --${name} needs a value.`);
    flags[name] = value;
    if (equals === -1) index += 1;
  }
  return { command, flags };
};
