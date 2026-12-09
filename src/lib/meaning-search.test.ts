import assert from "node:assert/strict";
import test from "node:test";
import { estimateTokens } from "./meaning-search.ts";

test("the token budget counts non-Latin text at its worst case, so it cannot be overspent several times over", () => {
  assert.equal(estimateTokens(["refund my order"]), 4);
  assert.equal(estimateTokens(["我要退款"]), 4);
});
