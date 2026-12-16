// Loads optional test secrets from a local, gitignored `.env.test` (KEY=value lines) into process.env.
// Live tests read ONLY process.env and skip with a warning when their variables are missing.
import { existsSync, readFileSync } from "node:fs";

const FILE = ".env.test";

if (existsSync(FILE)) {
  for (const line of readFileSync(FILE, "utf8").split("\n")) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (match !== null && match[1] !== undefined && process.env[match[1]] === undefined) {
      process.env[match[1]] = match[2] ?? "";
    }
  }
}
