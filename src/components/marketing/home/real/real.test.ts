import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import test from "node:test";

const dir = new URL(".", import.meta.url);

test("every product picture the sections use is a file in public/images", () => {
  const files = readdirSync(dir).filter((f) => f.endsWith(".tsx"));
  const named = files.flatMap((f) => readFileSync(new URL(f, dir), "utf8").match(/\/images\/product-screens\/[\w-]+\.webp/g) ?? []);
  assert.ok(named.length >= 6);
  for (const src of new Set(named)) assert.ok(existsSync(new URL(`../../../../../public${src}`, dir)), `${src} is missing`);
});

test("the preview page is kept out of search results", () => {
  const layout = readFileSync(new URL("../../../../app/(frontend)/sections-preview/layout.tsx", dir), "utf8");
  assert.match(layout, /noIndex/);
});

test("every product picture the closing takes use is a file in public/images", () => {
  const src = readFileSync(new URL("../rounds/closing-takes.tsx", dir), "utf8");
  const named = src.match(/\/images\/product-screens\/[\w-]+\.webp/g) ?? [];
  assert.ok(named.length >= 3);
  for (const s of new Set(named)) assert.ok(existsSync(new URL(`../../../../../public${s}`, dir)), `${s} is missing`);
});
