// Consumer smoke test: packs the kit, installs the tarball into a fresh temp project and proves that
// every subpath type-checks, imports at runtime and that the CLI bin starts. No dependencies.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(fs.readFileSync(path.join(repo, "package.json"), "utf8"));
const PACKAGE = pkg.name;
const TIMEOUT_MS = 300_000;
const MODULE_FILE = /^package\/dist\/([^/]+)\/index\.js$/;

const step = (name, fn) => {
  process.stdout.write(`consumer-smoke: ${name} ...\n`);
  try {
    return fn();
  } catch (error) {
    const stderr = error.stderr ? String(error.stderr) : "";
    const stdout = error.stdout ? String(error.stdout) : "";
    process.stderr.write(`consumer-smoke: FAIL at step "${name}"\n${stdout}${stderr}${error.message}\n`);
    throw Object.assign(error, { smokeStep: name });
  }
};

const run = (cmd, args, cwd, env = process.env) =>
  execFileSync(cmd, args, { cwd, env, encoding: "utf8", timeout: TIMEOUT_MS, stdio: ["ignore", "pipe", "pipe"] });

const runExpectingExit = (cmd, args, cwd, env, expected) => {
  try {
    const stdout = run(cmd, args, cwd, env);
    if (expected === 0) return stdout;
    throw new Error(`expected exit ${expected}, got 0:\n${stdout}`);
  } catch (error) {
    if (error.status === undefined) throw error;
    if (error.status !== expected) throw new Error(`expected exit ${expected}, got ${error.status}:\n${error.stdout}${error.stderr}`);
    return String(error.stdout);
  }
};

// npm 12 keys the pack result by package name, older npm returns an array.
const firstPackEntry = (json) => (Array.isArray(json) ? json[0] : Object.values(json)[0]);

const moduleNames =(files) =>
  files.map((file) => MODULE_FILE.exec(`package/${file.path}`)?.[1]).filter((name) => name !== undefined).sort();

const checkSource = (modules) => {
  const imports = modules.map((m, i) => `import * as m${i} from "${PACKAGE}/${m}";`);
  const asserts = modules.map((m, i) => `assert.ok(Object.keys(m${i}).length > 0, "module ${m} exports nothing");`);
  const rootKeys = modules.map((m) => `"${m.replace(/-([a-z])/g, (_, c) => c.toUpperCase())}"`);
  return [
    'import assert from "node:assert/strict";',
    `import * as root from "${PACKAGE}";`,
    ...imports,
    "",
    "assert.ok(Object.keys(root).length > 0, \"root exports nothing\");",
    `const expectedNamespaces: readonly string[] = [${rootKeys.join(", ")}];`,
    "for (const key of expectedNamespaces) {",
    "  assert.ok(key in root, `root is missing namespace ${key}`);",
    "}",
    ...asserts,
    `console.log("check.ts: ${modules.length} modules imported");`,
    "",
  ].join("\n");
};

const writeProject = (dir, modules, tgz) => {
  const manifest = {
    name: "consumer-smoke",
    private: true,
    type: "module",
    dependencies: { [PACKAGE]: `file:${tgz}` },
    devDependencies: { typescript: pkg.devDependencies.typescript, "@types/node": pkg.devDependencies["@types/node"] },
  };
  const tsconfig = {
    compilerOptions: {
      strict: true,
      module: "NodeNext",
      moduleResolution: "NodeNext",
      target: "ES2022",
      skipLibCheck: false,
      noEmit: true,
      types: ["node"],
    },
    include: ["check.ts"],
  };
  fs.writeFileSync(path.join(dir, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  fs.writeFileSync(path.join(dir, "tsconfig.json"), `${JSON.stringify(tsconfig, null, 2)}\n`);
  fs.writeFileSync(path.join(dir, "check.ts"), checkSource(modules));
};

const moveToTrash = (dir) => {
  const trash = path.join(repo, "trash");
  fs.mkdirSync(trash, { recursive: true });
  const target = path.join(trash, `smoke-${Date.now()}`);
  execFileSync("mv", [dir, target]);
  process.stdout.write(`consumer-smoke: temp project moved to ${target}\n`);
};

const main = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shopkit-smoke-"));
  try {
    step("build", () => run("npm", ["run", "build"], repo));
    const packed = step("npm pack", () => firstPackEntry(JSON.parse(run("npm", ["pack", "--json", "--pack-destination", dir], repo))));
    const modules = moduleNames(packed.files);
    if (modules.length === 0) throw new Error("no dist/*/index.js modules found in the tarball");
    const tgz = path.join(dir, packed.filename);
    writeProject(dir, modules, tgz);
    step("npm install", () => run("npm", ["install", "--no-audit", "--no-fund"], dir));
    step("tsc", () => run("npx", ["tsc", "-p", "."], dir));
    step("node check.ts", () => process.stdout.write(run("node", ["check.ts"], dir)));
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/FRANZPAY|WEBHOOK|OPENROUTER/i.test(key)));
    step("shopkit usage", () => {
      const usage = run("npx", ["shopkit"], dir, env);
      if (!usage.includes("shopkit")) throw new Error(`usage text missing:\n${usage}`);
    });
    step("shopkit doctor (expects FAIL exit)", () => {
      const out = runExpectingExit("npx", ["shopkit", "doctor", "--env", "missing.env"], dir, env, 1);
      if (out.trim().length === 0) throw new Error("doctor printed no readable lines");
      process.stdout.write(out);
    });
    process.stdout.write(`consumer-smoke: OK ${modules.length} modules\n`);
  } finally {
    moveToTrash(dir);
  }
};

try {
  main();
} catch (error) {
  process.stderr.write(`consumer-smoke: FAILED (${error.smokeStep ?? "setup"}): ${error.message}\n`);
  process.exitCode = 1;
}
