import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import test from "node:test";

const dir = new URL(".", import.meta.url);

test("every product picture the sections use is a file in public/images", () => {
  const dirs = [dir, new URL("../rounds/error-groups/", dir)];
  const files = dirs.flatMap((d) => readdirSync(d).filter((f) => /\.tsx?$/.test(f) && !f.includes(".test.")).map((f) => new URL(f, d)));
  const named = files.flatMap((f) => readFileSync(f, "utf8").match(/\/images\/product-screens\/[\w-]+\.webp/g) ?? []);
  assert.ok(named.length >= 6);
  for (const src of new Set(named)) assert.ok(existsSync(new URL(`../../../../../public${src}`, dir)), `${src} is missing`);
});

test("the preview page is kept out of search results", () => {
  const layout = readFileSync(new URL("../../../../app/(frontend)/sections-preview/layout.tsx", dir), "utf8");
  assert.match(layout, /noIndex/);
});
