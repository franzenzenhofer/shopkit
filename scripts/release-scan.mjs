// Release gate: scans every file that will be published (the export tree and the packed tarball) for secrets and
// private names. Generic secret patterns are built in; private names come from a LOCAL, gitignored file
// `.release-denylist` (one case-insensitive word or regex per line), so this public script reveals nothing.
// Usage: node scripts/release-scan.mjs <dir-or-tgz> [...]. Exit 1 on any finding.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, renameSync, mkdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SECRET_PATTERNS = [
  /sk_(live|test)_[A-Za-z0-9]{12,}/, /pk_(live|test)_[A-Za-z0-9]{12,}/, /whsec_[A-Za-z0-9]{16,}/,
  /sk-or-v1-[a-f0-9]{20,}/, /sk-ant-[A-Za-z0-9_-]{20,}/, /AKIA[0-9A-Z]{16}/, /ghp_[A-Za-z0-9]{30,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/, /xox[bp]-[A-Za-z0-9-]{20,}/, /\b[a-f0-9]{32}\b(?=.*(account|zone))/i,
];
const denylist = existsSync(".release-denylist")
  ? readFileSync(".release-denylist", "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"))
      .map((l) => new RegExp(l, "i"))
  : [];
if (denylist.length === 0) {
  console.error("release-scan: .release-denylist is missing or empty; refusing to pass without private names.");
  process.exit(1);
}

const walk = (dir) => statSync(dir).isFile() ? [dir] : readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  if (name === "node_modules" || name === ".git") return [];
  return statSync(path).isDirectory() ? walk(path) : [path];
});

const unpack = (tgz) => {
  const dir = mkdtempSync(join(tmpdir(), "shopkit-scan-"));
  execFileSync("tar", ["-xzf", tgz, "-C", dir]);
  return dir;
};

const findings = [];
const temps = [];
for (const target of process.argv.slice(2)) {
  const root = target.endsWith(".tgz") ? (temps.push(unpack(target)), temps.at(-1)) : target;
  for (const file of walk(root)) {
    const lines = readFileSync(file, "utf8").split("\n");
    lines.forEach((line, i) => {
      for (const pattern of [...SECRET_PATTERNS, ...denylist]) {
        if (pattern.test(line)) findings.push(`${file.replace(root, target)}:${i + 1}: ${pattern}`);
      }
    });
  }
}
for (const dir of temps) {
  mkdirSync("trash", { recursive: true });
  renameSync(dir, join("trash", `scan-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`));
}
if (findings.length > 0) {
  console.error(`release-scan: ${findings.length} finding(s)`);
  for (const f of findings) console.error(`  ${f}`);
  process.exit(1);
}
console.log(`release-scan: 0 findings in ${process.argv.slice(2).join(", ")}`);
