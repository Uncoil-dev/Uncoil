import assert from "node:assert/strict";
import test from "node:test";
import { applyChanges, diffPrices } from "./price-refresh.mjs";

const ours = [
  { id: "gpt-4o", input: 2.5, output: 10, cached: 1.25 },
  { id: "cheap", input: 1, output: 4 },
  { id: "gone", input: 1, output: 2 },
];
const entry = (input, output, cached) => ({ input_cost_per_token: input / 1e6, output_cost_per_token: output / 1e6, cache_read_input_token_cost: cached === undefined ? undefined : cached / 1e6 });

test("reports changed prices for listed models only", () => {
  const { changes } = diffPrices(ours, { "gpt-4o": entry(2, 8, 1), cheap: entry(1, 4), unlisted: entry(9, 9) });
  assert.deepEqual(changes, [{ id: "gpt-4o", input: 2, output: 8, cached: 1, was: { input: 2.5, output: 10, cached: 1.25 } }]);
});

test("rejects drops over 85 percent and entries without an output price", () => {
  const { changes, rejected } = diffPrices(ours, { "gpt-4o": entry(0.2, 10), cheap: { input_cost_per_token: 1e-6 }, gone: { ...entry(1, 2), output_cost_per_token: 0 } });
  assert.deepEqual(changes, []);
  assert.deepEqual(rejected.map((r) => r.id), ["gpt-4o", "cheap", "gone"]);
});

test("rewrites only the changed fields on the model's own line", () => {
  const source = `export const PRICES_CHECKED = "2026-12-06";\n  { id: "gpt-4o", name: "GPT-4o", input: 2.5, output: 10, cached: 1.25, context: 1 },\n  { id: "gpt-4o-mini", input: 2.5, output: 10, context: 1 },\n`;
  const out = applyChanges(source, [{ id: "gpt-4o", input: 2, output: 8, cached: 1 }]);
  assert.match(out, /id: "gpt-4o", name: "GPT-4o", input: 2, output: 8, cached: 1, context: 1/);
  assert.match(out, /id: "gpt-4o-mini", input: 2.5, output: 10,/);
});

test("leaves a model with a dated price change alone, so older runs keep their price", () => {
  const { changes, rejected } = diffPrices([{ id: "dated", input: 0.75, output: 3.75, dated: true }], { dated: entry(1.5, 7.5) });
  assert.deepEqual(changes, []);
  assert.deepEqual(rejected.map((r) => r.id), ["dated"]);
});

test("finds models the public list names with a provider prefix, and Mistral's newest model behind a short name", () => {
  const { changes } = diffPrices([{ id: "gemini-x", input: 1, output: 4 }, { id: "mistral-big", input: 1, output: 4 }], { "gemini/gemini-x": entry(2, 8), "mistral/mistral-big": entry(1, 4), "mistral/mistral-big-latest": entry(3, 9) });
  assert.deepEqual(changes.map((c) => [c.id, c.input, c.output]), [["gemini-x", 2, 8], ["mistral-big", 3, 9]]);
});
