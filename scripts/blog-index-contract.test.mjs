import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync("src/app/(frontend)/blog/page.tsx", "utf8");

test("blog index composes the front frame, the article index and the close", () => {
  assert.match(source, /BlogFront/);
  assert.match(source, /ArticleIndex/);
  assert.match(source, /BlogEnd/);
});

test("blog index keeps newsletter signup in the global footer only", () => {
  assert.doesNotMatch(source, /NewsletterCta/);
  assert.doesNotMatch(source, /Monthly dispatch/);
});
