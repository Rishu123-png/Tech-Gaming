import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * Regression guard: production source must not carry demo records, demo modules, or demo labels.
 * Test fixtures belong under tests/ and are not scanned here.
 */

const root = join(process.cwd(), "src");

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(full);
  }
  return out;
}

const files = walk(root);

const forbidden: { label: string; pattern: RegExp }[] = [
  { label: "import of removed data/demo module", pattern: /@\/data\/demo\b/ },
  { label: "DemoBadge component", pattern: /\bDemoBadge\b/ },
  { label: "demo tournament id", pattern: /["'`]demo-[a-z]/ },
  { label: "visible 'Demo data' label", pattern: />\s*Demo data\s*</ },
  { label: "sample-standings copy", pattern: /Sample (standings|rows)|demonstration (data|listings)/i },
  { label: "hardcoded sample player", pattern: /NOVA_SHADE|KRYPT0N|SQUAD NOVA/ },
];

test("production source contains no demo data modules, records or labels", () => {
  const hits: string[] = [];
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    for (const { label, pattern } of forbidden) {
      if (pattern.test(text)) hits.push(`${relative(process.cwd(), file)}: ${label}`);
    }
  }
  assert.deepEqual(hits, []);
});

test("the removed demo module stays removed", () => {
  assert.throws(() => statSync(join(root, "data", "demo.ts")));
});
