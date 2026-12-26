import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { costMicroUsd, HIGHEST_LIST_PRICE, maxCostMicroUsd, totalMaxCostMicroUsd } from "./ai-cost";
import { listPricesAt } from "./list-prices";

const call = { model: "gpt-4o-mini", input: ["hello"], maxOutputTokens: 100 };

describe("the most a call can cost", () => {
  it("counts every byte as a token, so no script or symbol can cost more than was set aside", () => {
    const latin = maxCostMicroUsd({ ...call, input: ["a".repeat(10_000)] })!;
    const japanese = maxCostMicroUsd({ ...call, input: ["漢".repeat(10_000)] })!;
    expect(latin).toBe(Math.ceil(10_100 * 0.15 + 100 * 0.6));
    expect(japanese).toBe(Math.ceil(30_100 * 0.15 + 100 * 0.6));
  });

  it("is unknown for the whole group when one model has no price", () => {
    expect(totalMaxCostMicroUsd([call, call])).toBe(maxCostMicroUsd(call)! * 2);
    expect(totalMaxCostMicroUsd([call, { ...call, model: "a-model-without-a-price" }])).toBeNull();
  });

  it("is unknown for an old version that costs more than the model it is named after", () => {
    expect(maxCostMicroUsd({ ...call, model: "gpt-4o-2024-08-06" })).toBe(maxCostMicroUsd({ ...call, model: "gpt-4o" }));
    for (const model of ["gpt-4o-2024-05-13", "openai/GPT-4o-2024-05-13"]) expect(maxCostMicroUsd({ ...call, model })).toBeNull();
  });

  it("uses a stand-in price no listed model is above", () => {
    for (const price of listPricesAt(Date.now())) {
      expect(price.inputPerM).toBeLessThanOrEqual(HIGHEST_LIST_PRICE.inputPerM);
      expect(price.outputPerM).toBeLessThanOrEqual(HIGHEST_LIST_PRICE.outputPerM);
    }
  });
});

describe("what a call cost", () => {
  it("uses the provider's own cost when it gives one, and never trusts a broken number", () => {
    expect(costMicroUsd(call, { status: 200, usage: { inputTokens: 1, outputTokens: 1, costUsd: 0.002 } })).toBe(2000);
    expect(costMicroUsd({ ...call, model: "gpt-4o" }, { status: 200, usage: { inputTokens: 1000, outputTokens: 100, costUsd: 0 } })).toBe(3500);
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, -1]) expect(costMicroUsd(call, { status: 200, usage: { inputTokens: bad, outputTokens: 1, costUsd: bad } })).toBe(maxCostMicroUsd(call));
  });
});

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\./.test(entry.name) ? [path] : [];
  });
}

it("every file that calls a model on Uncoil's key reserves its cost first", () => {
  const paid = /completeWithFallback\(|streamWithFallback\(|embedTexts\(|https:\/\/api\.(openai|anthropic)\.com\/v1\/(chat|messages|embeddings)/;
  // ai-probe asks one fixed question of a few tokens, at most once a minute, so it has nothing to reserve.
  const callers = [...sources(join(process.cwd(), "src/app")).filter((path) => path.endsWith("route.ts")), ...sources(join(process.cwd(), "src/lib")).filter((path) => !/(llm-chain|meaning-search|ai-probe)\.ts$/.test(path))].filter((path) => paid.test(readFileSync(path, "utf8")));
  expect(callers.length).toBeGreaterThanOrEqual(11);
  expect(callers.filter((path) => !/startAi\(/.test(readFileSync(path, "utf8")))).toEqual([]);
});
