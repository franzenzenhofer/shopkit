// Writes docs/llms.md: docs/llms-intro.md followed by every module README (src/<module>/README.md), in a fixed order.
// Run: node scripts/gen-llms.mjs
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";

const ORDER = ["money", "tax", "cart", "catalog", "inventory", "search", "promotions", "codes", "vouchers", "orders",
  "checkout", "franzpay", "bank-transfer", "invoices", "shipping", "store", "http", "seo", "i18n",
  "crypto", "auth", "mail", "jobs", "reconcile", "accounting", "privacy", "approvals", "ai", "analytics", "errors"];

const present = readdirSync("src", { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(`src/${d.name}/README.md`))
  .map((d) => d.name);
const ordered = [...ORDER.filter((m) => present.includes(m)), ...present.filter((m) => !ORDER.includes(m)).sort()];

const demote = (text) => text.replace(/^(#+) /gm, (_, hashes) => `${hashes}# `);
const sections = ordered.map((m) => `\n---\n\n## Module \`${m}\` (import from \`@franzai/shopkit/${m}\`)\n\n${demote(readFileSync(`src/${m}/README.md`, "utf8").trim())}\n`);
writeFileSync("docs/llms.md", `${readFileSync("docs/llms-intro.md", "utf8").trim()}\n${sections.join("")}`);
console.log(`docs/llms.md: ${ordered.length} modules (${ordered.join(", ")})`);
