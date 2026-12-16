// Keeps docs/recipes.md and docs/recipes-src/NN-*.ts identical (apart from the import paths).
// Usage: node scripts/check-recipes.mjs          check, exit 1 on any difference
//        node scripts/check-recipes.mjs --write  rewrite the ts blocks of the markdown from the source files
import { readdirSync, readFileSync, writeFileSync } from "node:fs";

const SRC = "docs/recipes-src";
const MD = "docs/recipes.md";
const toPackage = (code) => code.replace(/"\.\.\/\.\.\/src\/([a-z0-9-]+)\/index\.ts"/g, '"@franzai/shopkit/$1"');

const sources = new Map(readdirSync(SRC).filter((f) => /^\d\d-.*\.ts$/.test(f))
  .map((f) => [Number(f.slice(0, 2)), toPackage(readFileSync(`${SRC}/${f}`, "utf8")).trimEnd()]));

const BLOCK = /(^## (\d+)\.[^\n]*\n(?:(?!^## )[\s\S])*?```ts\n)([\s\S]*?)(\n```)/gm;
const write = process.argv.includes("--write");
const problems = [];
const seen = new Set();
const markdown = readFileSync(MD, "utf8").replace(BLOCK, (all, head, number, code, tail) => {
  const n = Number(number);
  seen.add(n);
  const expected = sources.get(n);
  if (expected === undefined) {
    console.log(`recipe ${n}: no source file, not checked`);
    return all;
  }
  if (code !== expected) problems.push(`recipe ${n}: markdown differs from ${SRC}`);
  return write ? `${head}${expected}${tail}` : all;
});
for (const n of sources.keys()) if (!seen.has(n)) problems.push(`source ${n} has no recipe block in ${MD}`);

if (write) writeFileSync(MD, markdown);
if (problems.length > 0 && !write) {
  problems.forEach((p) => console.error(p));
  process.exit(1);
}
console.log(`${write ? "wrote" : "checked"} ${sources.size} recipes`);
