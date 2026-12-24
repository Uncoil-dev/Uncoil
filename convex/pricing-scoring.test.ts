import assert from "node:assert/strict";
import test from "node:test";
import { SUGGESTED_PRICES, cacheTokensFrom, checkPrices, costFromTokens, findListPrice, findPrice, parsePriceInput, resolveCost, resolveCostUsd, suggestedPricesAt, withCostSource, type ModelPrice } from "./modelPricing.ts";
import { listPricesAt } from "../src/lib/list-prices.ts";
import { DEFAULT_JUDGE_MODEL, MAX_DAILY_LIMIT, checkTrigger, estimatedGradeCost, judgeCost, judgeModel, startOfUtcDay, stepMatches, type RuleTrigger } from "./autoScoring.ts";

const LIST_PRICES = listPricesAt("2026-12-24T00:00:00Z");
const price = (pattern: string, inputPerM = 1, outputPerM = 2): ModelPrice => ({ pattern, inputPerM, outputPerM });

test("checkPrices accepts a valid list and the suggested prices", () => {
  assert.equal(checkPrices([]), null);
  assert.equal(checkPrices(SUGGESTED_PRICES), null);
  assert.equal(checkPrices([price("free-model", 0, 0)]), null);
});

test("checkPrices rejects bad lists", () => {
  assert.match(checkPrices([price("  ")]) ?? "", /model name/);
  assert.match(checkPrices([price("a"), price("A")]) ?? "", /twice/);
  assert.match(checkPrices([price("x".repeat(121))]) ?? "", /120/);
  assert.match(checkPrices([price("a", -1)]) ?? "", /between 0/);
  assert.match(checkPrices([price("a", 1, 10_001)]) ?? "", /between 0/);
  assert.match(checkPrices([price("a", Number.NaN)]) ?? "", /between 0/);
  assert.match(checkPrices([{ ...price("a"), note: "n".repeat(201) }]) ?? "", /200/);
  const many = Array.from({ length: 51 }, (_, i) => price(`m${i}`));
  assert.match(checkPrices(many) ?? "", /at most 50/);
});

test("a blank price field is flagged instead of being saved as free", () => {
  assert.ok(Number.isNaN(parsePriceInput("")));
  assert.ok(Number.isNaN(parsePriceInput("   ")));
  assert.equal(parsePriceInput(" 0.15 "), 0.15);
  assert.equal(parsePriceInput("0"), 0);
  assert.match(checkPrices([price("a", parsePriceInput(""), 1)]) ?? "", /between 0/);
});

test("findPrice picks the longest matching prefix, case-insensitively", () => {
  assert.equal(findPrice("GPT-4o-mini-2024", SUGGESTED_PRICES)?.pattern, "gpt-4o-mini");
  assert.equal(findPrice("gpt-4o-2024", SUGGESTED_PRICES)?.pattern, "gpt-4o");
  assert.equal(findPrice("  gpt-4.1-nano ", SUGGESTED_PRICES)?.pattern, "gpt-4.1-nano");
});

test("suggested prices cover current Claude and GPT-5 dated model ids", () => {
  const rate = (id: string) => {
    const found = findPrice(id, SUGGESTED_PRICES);
    return found && [found.inputPerM, found.outputPerM];
  };
  assert.deepEqual(rate("claude-sonnet-4-6-20260115"), [3, 15]);
  assert.deepEqual(rate("claude-haiku-4-5-20251001"), [1, 5]);
  assert.deepEqual(rate("claude-opus-4-7"), [5, 25]);
  assert.deepEqual(rate("claude-sonnet-5-5"), [2, 10]);
  assert.deepEqual(rate("gpt-5-mini-2025-08-07"), [0.25, 2]);
  assert.deepEqual(rate("gpt-5-2025-08-07"), [1.25, 10]);
});

test("newer models get their own suggested rate, not an older model's that shares the prefix", () => {
  const rate = (id: string) => {
    const found = findPrice(id, SUGGESTED_PRICES);
    return found && [found.inputPerM, found.outputPerM];
  };
  assert.deepEqual(rate("gpt-5.6-luna"), [0.2, 1.2]);
  assert.deepEqual(rate("gpt-5.5-2026-04-23"), [5, 30]);
  assert.deepEqual(rate("gpt-6.2-sol"), [2, 10]);
  assert.deepEqual(rate("gpt-6-luna"), [0.1, 0.5]);
  assert.deepEqual(rate("claude-fable-5-2"), [8, 40]);
  assert.deepEqual(rate("gemini-4-argon"), [4, 20]);
});

test("findPrice matches Bedrock ids with region and vendor prefixes", () => {
  const prices = [price("claude-3-5-sonnet", 3, 15), price("llama3-70b", 2.65, 3.5)];
  assert.equal(findPrice("anthropic.claude-3-5-sonnet-20240620-v1:0", prices)?.pattern, "claude-3-5-sonnet");
  assert.equal(findPrice("us.anthropic.claude-3-5-sonnet-20241022-v2:0", prices)?.pattern, "claude-3-5-sonnet");
  assert.equal(findPrice("arn:aws:bedrock:us-east-1:123456789012:inference-profile/eu.anthropic.claude-3-5-sonnet-20241022-v2:0", prices)?.pattern, "claude-3-5-sonnet");
  assert.equal(findPrice("meta.llama3-70b-instruct-v1:0", prices)?.pattern, "llama3-70b");
  assert.equal(findPrice("publishers/google/models/gemini-1.5-pro", prices), null);
});

test("findPrice matches gateway-prefixed model ids and still prefers the longest name", () => {
  assert.equal(findPrice("openai/gpt-4o-mini", SUGGESTED_PRICES)?.pattern, "gpt-4o-mini");
  assert.equal(findPrice("azure/openai/GPT-4.1-nano", SUGGESTED_PRICES)?.pattern, "gpt-4.1-nano");
  assert.equal(findPrice("openai/gpt-4o", [price("openai/gpt-4o", 5, 5), price("gpt-4o", 1, 1)])?.inputPerM, 5);
  assert.equal(findPrice("openai/", SUGGESTED_PRICES), null);
});

test("findPrice returns null for unknown or empty inputs", () => {
  assert.equal(findPrice("mystery", SUGGESTED_PRICES), null);
  assert.equal(findPrice(undefined, SUGGESTED_PRICES), null);
  assert.equal(findPrice("   ", SUGGESTED_PRICES), null);
  assert.equal(findPrice("gpt-4o", undefined), null);
  assert.equal(findPrice("gpt-4o", []), null);
  assert.equal(findPrice("gpt-4o", [price("  ")]), null);
});

test("costFromTokens converts per-million prices and clamps bad token counts", () => {
  const p = price("m", 2, 10);
  assert.equal(costFromTokens(p, 1_000_000, 1_000_000), 12);
  assert.equal(costFromTokens(p, 0, 0), 0);
  assert.equal(costFromTokens(p, -5, Number.NaN), 0);
  assert.equal(costFromTokens(p, Number.POSITIVE_INFINITY, 500_000), 5);
});

test("costFromTokens prices cache reads and writes at their own rates, inside the input count", () => {
  const p: ModelPrice = { pattern: "m", inputPerM: 3, outputPerM: 15, cacheReadPerM: 0.3, cacheWritePerM: 3.75 };
  // 100 plain input, 800 cache reads, 100 cache writes, 500 output.
  assert.equal(costFromTokens(p, 1000, 500, { read: 800, write: 100 }), (100 * 3 + 800 * 0.3 + 100 * 3.75 + 500 * 15) / 1e6);
  // Cache counts larger than the input were counted apart from it, so they are added on top.
  assert.equal(costFromTokens(p, 100, 0, { read: 800, write: 100 }), (100 * 3 + 800 * 0.3 + 100 * 3.75) / 1e6);
  // A price without cache rates charges cached tokens as input.
  assert.equal(costFromTokens(price("m", 2, 10), 1000, 0, { read: 800, write: 100 }), costFromTokens(price("m", 2, 10), 1000, 0));
});

test("cacheTokensFrom reads the usage shapes providers and integrations send", () => {
  assert.deepEqual(cacheTokensFrom({ usage: { cache_read_input_tokens: 800, cache_creation_input_tokens: 100 } }), { read: 800, write: 100 });
  assert.deepEqual(cacheTokensFrom({ usage: { prompt_tokens_details: { cached_tokens: 64 } } }), { read: 64, write: 0 });
  assert.deepEqual(cacheTokensFrom({ usage: { input_tokens_details: { cached_tokens: 32 } } }), { read: 32, write: 0 });
  assert.deepEqual(cacheTokensFrom({ usage: { input_token_details: { cache_read: 5, cache_write: 7 } } }), { read: 5, write: 7 });
  assert.deepEqual(cacheTokensFrom({ usage: { cachedContentTokenCount: 9 } }), { read: 9, write: 0 });
  assert.deepEqual(cacheTokensFrom({ cacheReadTokens: 3, cacheWriteTokens: 4 }), { read: 3, write: 4 });
  assert.deepEqual(cacheTokensFrom(undefined), { read: 0, write: 0 });
});

test("list prices carry cache rates: listed cache reads, and Anthropic cache writes at 1.25 times input", () => {
  const sonnet = findListPrice("claude-sonnet-4-6", LIST_PRICES);
  assert.equal(sonnet?.cacheWritePerM, sonnet!.inputPerM * 1.25);
  assert.ok(sonnet?.cacheReadPerM !== undefined && sonnet.cacheReadPerM < sonnet.inputPerM);
  assert.equal(findListPrice("gpt-4o", LIST_PRICES)?.cacheWritePerM, undefined);
});

test("a step is priced at the list price of the moment it ran, also when it arrives after a price change", () => {
  const cost = (modelId: string, at: string) => resolveCost(undefined, modelId, 1_000_000, 1_000_000, undefined, listPricesAt(at), false, { read: 500_000, write: 0 }).costUsd;
  for (const model of ["gemini-3.8-flash", "google/gemini-3.6-flash"]) {
    assert.equal(cost(model, "2027-01-01T07:59:59.999Z"), 0.375 + 0.0375 + 3.75);
    assert.equal(cost(model, "2027-01-01T08:00:00.000Z"), 0.75 + 0.075 + 7.5);
  }
  assert.equal(cost("gpt-4o", "2026-12-24T00:00:00Z"), cost("gpt-4o", "2027-02-01T00:00:00Z"));
});

test("suggested prices agree with the list prices before and after an announced change", () => {
  for (const at of ["2027-01-01T07:59:59.999Z", "2027-01-01T08:00:00.000Z"]) {
    const list = new Map(listPricesAt(at).map((item) => [item.pattern, item]));
    for (const item of suggestedPricesAt(Date.parse(at))) {
      const listed = list.get(item.pattern);
      if (listed) assert.deepEqual([item.pattern, item.inputPerM, item.outputPerM], [listed.pattern, listed.inputPerM, listed.outputPerM]);
    }
  }
  assert.equal(findPrice("gemini-3.8-flash", suggestedPricesAt(Date.parse("2027-01-02")))?.note, undefined);
});

test("Claude versions written with a dot get their own model's price, and an unlisted version gets none", () => {
  const claude = LIST_PRICES.filter((item) => item.pattern.startsWith("claude-"));
  assert.ok(claude.length > 10);
  for (const { pattern } of claude) {
    const dotted = `anthropic/${pattern.replace(/-(\d)-(\d)$/, "-$1.$2")}`;
    assert.equal(findListPrice(dotted, LIST_PRICES)?.pattern, pattern);
    assert.equal(findPrice(dotted, LIST_PRICES)?.pattern, pattern);
  }
  assert.equal(findListPrice("anthropic/claude-haiku-4.5-20251001", LIST_PRICES)?.pattern, "claude-haiku-4-5");
  assert.equal(findPrice("anthropic/claude-3.5-sonnet", [price("claude-3-5-sonnet")])?.pattern, "claude-3-5-sonnet");
  for (const unlisted of ["claude-haiku-4.6", "claude-opus-4.55", "claude-opus-5.9", "gpt-5.7", "gemini-2.6-flash"]) assert.equal(findListPrice(unlisted, LIST_PRICES), null, unlisted);
});

test("findListPrice takes date and version tags but never prices a newer model as an older one", () => {
  const list = [price("gpt-5"), price("gpt-4o"), price("gpt-4o-mini"), price("claude-3-5-sonnet")];
  assert.equal(findListPrice("gpt-4o-2024-08-06", list)?.pattern, "gpt-4o");
  assert.equal(findListPrice("gpt-4o-mini-2024-07-18", list)?.pattern, "gpt-4o-mini");
  assert.equal(findListPrice("openai/gpt-4o", list)?.pattern, "gpt-4o");
  assert.equal(findListPrice("us.anthropic.claude-3-5-sonnet-20241022-v2:0", list)?.pattern, "claude-3-5-sonnet");
  assert.equal(findListPrice("gpt-5.6-luna", list), null);
  assert.equal(findListPrice("gemini-3.1-pro-preview", [price("gemini-3.1-pro"), price("gemini-3.1-pro-preview")])?.pattern, "gemini-3.1-pro-preview");
  assert.equal(findListPrice("gpt-5-turbo", list), null);
  assert.equal(findListPrice("mistral-large-2411", [price("mistral-large")]), null);
  assert.equal(findListPrice("llama-3.3-70b", LIST_PRICES), null);
});

test("resolveCost orders reported, known zero, project prices, list prices, and says which was used", () => {
  const list = [price("gpt-4o", 2.5, 10)];
  assert.deepEqual(resolveCost(0.5, "gpt-4o", 1000, 1000, undefined, list), { costUsd: 0.5, source: "reported" });
  assert.deepEqual(resolveCost(0, "gpt-4o", 1000, 1000, undefined, list, true), { costUsd: 0, source: "reported" });
  assert.deepEqual(resolveCost(undefined, "gpt-4o", 1000, 0, [price("gpt-4o", 1, 1)], list), { costUsd: 0.001, source: "project" });
  assert.deepEqual(resolveCost(undefined, "gpt-4o", 1000, 0, undefined, list), { costUsd: 0.0025, source: "list" });
  assert.deepEqual(resolveCost(undefined, "mystery", 1000, 0, undefined, list), { costUsd: 0, source: "unpriced" });
  assert.deepEqual(resolveCost(undefined, "gpt-4o", 0, 0, undefined, list), { costUsd: 0, source: "none" });
});

test("withCostSource marks unknown prices and drops a mark the sender set", () => {
  assert.deepEqual(withCostSource({ a: 1 }, "unpriced"), { a: 1, costSource: "none" });
  assert.deepEqual(withCostSource({ costSource: "list" }, "unpriced"), { costSource: "none" });
  assert.deepEqual(withCostSource({ costSource: "none" }, "none"), {});
  assert.deepEqual(withCostSource({}, "list"), { costSource: "list" });
});

test("resolveCostUsd prefers a reported cost", () => {
  assert.equal(resolveCostUsd(0.5, "gpt-4o", 1000, 1000, SUGGESTED_PRICES), 0.5);
});

test("resolveCostUsd fills the gap from project prices", () => {
  const prices = [price("custom", 1, 2)];
  assert.equal(resolveCostUsd(undefined, "custom-1", 1_000_000, 500_000, prices), 2);
  assert.equal(resolveCostUsd(0, "custom-1", 1_000_000, 0, prices), 1);
});

test("resolveCostUsd never stores a non-finite or negative cost", () => {
  assert.equal(resolveCostUsd(Number.NaN, "unknown", 0, 0, undefined), 0);
  assert.equal(resolveCostUsd(Number.NaN, "unknown", 100, 100, [price("custom")]), 0);
  assert.equal(resolveCostUsd(-1, "custom", 0, 0, [price("custom")]), 0);
});

test("resolveCostUsd falls back to the reported value or zero", () => {
  assert.equal(resolveCostUsd(undefined, "custom", 0, 0, [price("custom")]), 0);
  assert.equal(resolveCostUsd(0, "custom", 0, 0, [price("custom")]), 0);
  assert.equal(resolveCostUsd(undefined, "unknown", 100, 100, [price("custom")]), 0);
  assert.equal(resolveCostUsd(undefined, undefined, 100, 100, undefined), 0);
  assert.equal(resolveCostUsd(Number.NaN, "custom", 1_000_000, 0, [price("custom", 3, 0)]), 3);
});

test("judgeModel and judgeCost handle known, unknown and zero input", () => {
  assert.equal(judgeModel(" gpt-4o-mini ")?.label, "GPT-4o mini");
  assert.equal(judgeModel("nope"), undefined);
  assert.equal(judgeModel(undefined), undefined);
  assert.equal(judgeCost("nope", 1000, 1000), 0);
  assert.equal(judgeCost("gpt-4o-mini", 0, 0), 0);
  assert.ok(Math.abs(judgeCost("gpt-4.1-mini", 1_000_000, 1_000_000) - 2) < 1e-9);
});

test("estimatedGradeCost uses the default model when none is given", () => {
  assert.equal(estimatedGradeCost(undefined), judgeCost(DEFAULT_JUDGE_MODEL, 1200, 120));
  assert.equal(estimatedGradeCost("unknown"), 0);
  assert.ok(estimatedGradeCost("gpt-4.1-mini") > estimatedGradeCost("gpt-4o-mini"));
  assert.ok(estimatedGradeCost(undefined) < estimatedGradeCost("gpt-4o-mini"));
});

test("stepMatches treats a missing trigger as every step", () => {
  assert.equal(stepMatches(undefined, {}), true);
  assert.equal(stepMatches({ when: "every" }, { spanType: "llm" }), true);
});

test("stepMatches filters on span type and model", () => {
  assert.equal(stepMatches({ when: "failed" }, { spanType: "error" }), true);
  assert.equal(stepMatches({ when: "failed" }, { spanType: "llm" }), false);
  assert.equal(stepMatches({ when: "run_end" }, { spanType: "run_end" }), true);
  assert.equal(stepMatches({ when: "run_end" }, {}), false);
  assert.equal(stepMatches({ when: "every", modelContains: " GPT " }, { modelId: "gpt-4o" }), true);
  assert.equal(stepMatches({ when: "every", modelContains: "claude" }, { modelId: "gpt-4o" }), false);
  assert.equal(stepMatches({ when: "every", modelContains: "claude" }, {}), false);
  assert.equal(stepMatches({ when: "every", modelContains: "  " }, {}), true);
});

test("checkTrigger validates when, model filter and daily cap", () => {
  assert.equal(checkTrigger(undefined), null);
  assert.equal(checkTrigger({ when: "every", dailyLimit: MAX_DAILY_LIMIT }), null);
  assert.match(checkTrigger({ when: "bad" } as unknown as RuleTrigger) ?? "", /Pick which/);
  assert.match(checkTrigger({ when: "every", modelContains: "x".repeat(81) }) ?? "", /80/);
  for (const dailyLimit of [0, 1.5, MAX_DAILY_LIMIT + 1, Number.NaN]) {
    assert.match(checkTrigger({ when: "every", dailyLimit }) ?? "", /daily cap/);
  }
});

test("startOfUtcDay rounds down to midnight UTC", () => {
  const midnight = Date.parse("2026-01-02T00:00:00.000Z");
  assert.equal(startOfUtcDay(midnight + 86_399_999), midnight);
  assert.equal(startOfUtcDay(midnight), midnight);
  assert.equal(startOfUtcDay(0), 0);
});
