import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { npmDirectVersions, pnpmDirectVersions, diffVersions } from "./lockfile-sync.mjs";

const PNPM = `lockfileVersion: '9.0'

importers:

  .:
    dependencies:
      '@scope/a':
        specifier: ^1.0.0
        version: 1.2.0(react@19.0.0)
      b:
        specifier: ^2.0.0
        version: 2.0.1
    devDependencies:
      c:
        specifier: ^3.0.0
        version: 3.1.0

  packages/other:
    dependencies:
      zzz:
        specifier: ^9.0.0
        version: 9.9.9

packages:
`;

test("pnpmDirectVersions reads root importer and strips peer suffixes", () => {
  assert.deepEqual(pnpmDirectVersions(PNPM), { "@scope/a": "1.2.0", b: "2.0.1", c: "3.1.0" });
});

test("npmDirectVersions resolves root dependencies", () => {
  const lock = JSON.stringify({
    packages: {
      "": { dependencies: { b: "^2.0.0" }, devDependencies: { "@scope/a": "^1.0.0" } },
      "node_modules/b": { version: "2.0.1" },
      "node_modules/@scope/a": { version: "1.2.0" },
    },
  });
  assert.deepEqual(npmDirectVersions(lock), { b: "2.0.1", "@scope/a": "1.2.0" });
});

test("diffVersions reports mismatches clearly", () => {
  const problems = diffVersions({ a: "1.0.0", b: "1.0.0" }, { a: "1.0.1", c: "2.0.0" });
  assert.deepEqual(problems, [
    "a: package-lock.json has 1.0.0, pnpm-lock.yaml has 1.0.1",
    "b: only in package-lock.json (1.0.0)",
    "c: only in pnpm-lock.yaml (2.0.0)",
  ]);
});

// Drift that exists today. Remove an entry once the lockfiles agree for it
// (a stale entry fails the test), and never add new ones: regenerate both lockfiles instead.
const KNOWN_DRIFT = new Set([
  "@radix-ui/react-slot",
  "@xyflow/react",
  "inngest",
  "lucide-react",
  "posthog-js",
  "recharts",
  "vite",
  "vitest",
]);

test("package-lock.json and pnpm-lock.yaml agree on direct dependencies", () => {
  const npm = npmDirectVersions(readFileSync("package-lock.json", "utf8"));
  const pnpm = pnpmDirectVersions(readFileSync("pnpm-lock.yaml", "utf8"));
  const problems = diffVersions(npm, pnpm);
  const drifted = new Set(problems.map((p) => p.split(":")[0]));
  const fresh = problems.filter((p) => !KNOWN_DRIFT.has(p.split(":")[0]));
  assert.equal(
    fresh.length,
    0,
    `Lockfiles are out of sync. Regenerate both (npm install --package-lock-only and pnpm install --lockfile-only):\n${fresh.join("\n")}`,
  );
  const stale = [...KNOWN_DRIFT].filter((n) => !drifted.has(n));
  assert.equal(stale.length, 0, `Now in sync, remove from KNOWN_DRIFT: ${stale.join(", ")}`);
});

test("package manifests have no duplicate top-level keys, which the production builder rejects", () => {
  for (const file of ["package.json", "packages/ts-sdk/package.json", "packages/playwright/package.json"]) {
    const keys = [...readFileSync(file, "utf8").matchAll(/^  "([^"]+)":/gm)].map((match) => match[1]);
    const duplicates = keys.filter((key, index) => keys.indexOf(key) !== index);
    assert.deepEqual(duplicates, [], `${file} repeats ${duplicates.join(", ")}`);
  }
});

test("Tailwind's build step resolves a magic-string that Node 22.11 can require", () => {
  // The production image builds on Node 22.11, which cannot require() ESM-only packages; magic-string 1.x is ESM-only.
  for (const block of readFileSync("pnpm-lock.yaml", "utf8").split(/\n(?=  \S)/)) {
    if (!block.startsWith("  '@tailwindcss/node@")) continue;
    const version = block.match(/magic-string: (\S+)/)?.[1];
    if (version) assert.match(version, /^0\./, `${block.split("\n")[0].trim()} uses magic-string ${version}`);
  }
});
