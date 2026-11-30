import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { isProductFeatureSlug, productFeatureSlugs } from "./product-features.ts";

test("product feature slugs are unique, URL-safe path segments", () => {
  assert.ok(productFeatureSlugs.length > 0);
  assert.equal(new Set(productFeatureSlugs).size, productFeatureSlugs.length);
  for (const slug of productFeatureSlugs) {
    assert.match(slug, /^[a-z0-9]+(-[a-z0-9]+)*$/, `"${slug}" must be lowercase kebab-case`);
    assert.equal(encodeURIComponent(slug), slug);
  }
});

test("core product pages stay in the route list", () => {
  for (const slug of ["trace-viewer", "cost-dashboard", "tool-calls", "llm-calls", "failures", "runtime-control", "evaluation-engine"]) {
    assert.ok((productFeatureSlugs as readonly string[]).includes(slug), `missing ${slug}`);
  }
});


test("isProductFeatureSlug rejects inherited object keys and unknown slugs", () => {
  assert.equal(isProductFeatureSlug("trace-viewer"), true);
  for (const slug of ["constructor", "toString", "__proto__", "missing"]) assert.equal(isProductFeatureSlug(slug), false, slug);
});

test("tool-calls page describes per-tool summaries with the figures the trace summary computes", () => {
  const source = readFileSync("src/app/(frontend)/product/[feature]/page.tsx", "utf8");
  const start = source.indexOf('"tool-calls": {');
  const block = source.slice(start, source.indexOf('"llm-calls": {', start));
  const answer = block.match(/q: "Can I aggregate tool usage across an agent\?", a: "([^"]*)"/)?.[1] ?? "";
  assert.match(answer, /calls/);
  assert.match(answer, /cost/);
  assert.match(answer, /latency/);
  assert.doesNotMatch(answer, /failure rate/i, "per-tool summaries do not report a failure rate");
});
