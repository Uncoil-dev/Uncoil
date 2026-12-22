import { describe, expect, it } from "vitest";
import { cheaperModel, rankCostFixes, totalSaved, type ModelUsage } from "./cost-doctor";
import { getModel } from "@/lib/tools/models";

const usage = (over: Partial<ModelUsage> = {}): ModelUsage => ({
  model: "gpt-4o", calls: 1000, costUsd: 10, smallCalls: 0, smallInputTokens: 0, smallOutputTokens: 0, smallCostUsd: 0, bigPromptCalls: 0, bigPromptInputTokens: 0, ...over,
});

describe("cost doctor", () => {
  it("prices the model-size fix as the drop in list price on the same tokens", () => {
    // 100 calls x (1,000 in, 200 out) on gpt-4o = $0.45; on a model 35% as dear or less the same tokens cost less.
    const row = usage({ smallCalls: 100, smallInputTokens: 100_000, smallOutputTokens: 20_000, smallCostUsd: 0.45 });
    const [fix] = rankCostFixes({ models: [row], duplicates: [], retries: [] });
    expect(fix.rule).toBe("model-size");
    const cheaper = cheaperModel(getModel("gpt-4o")!)!;
    expect(cheaper.input).toBeLessThanOrEqual(2.5 * 0.35);
    expect(fix.savedUsd).toBeCloseTo(0.45 - (100_000 * cheaper.input + 20_000 * cheaper.output) / 1e6, 2);
    expect(fix.title).toContain(cheaper.name);
  });

  it("never suggests a retired model", () => {
    const suggested = (id: string) => cheaperModel(getModel(id)!)?.id;
    expect(suggested("claude-fable-5")).toBe("claude-sonnet-4-6");
    expect(suggested("claude-fable-5-1")).toBe("claude-sonnet-4-6");
    expect(suggested("gpt-4.1-mini")).toBe("gpt-6-luna");
    expect(suggested("claude-opus-4-1")).toBe("claude-opus-4-6");
    expect(suggested("claude-opus-4")).toBe("claude-opus-4-6");
  });

  it("ignores too few small calls, unknown models and models with nothing cheaper", () => {
    const rows = [usage({ smallCalls: 5, smallCostUsd: 5 }), usage({ model: "my-private-model", smallCalls: 500, smallCostUsd: 5 }), usage({ model: "gpt-5-nano", smallCalls: 500, smallCostUsd: 5 })];
    expect(rankCostFixes({ models: rows, duplicates: [], retries: [] })).toEqual([]);
  });

  it("estimates the prompt trim from the model's input price", () => {
    const [fix] = rankCostFixes({ models: [usage({ bigPromptCalls: 10, bigPromptInputTokens: 1_000_000 })], duplicates: [], retries: [] });
    expect(fix.rule).toBe("prompt-size");
    expect(fix.savedUsd).toBeCloseTo(0.75, 2); // 30% of 1M tokens at $2.50 per million
  });

  it("counts duplicates and runaway retries as the money they wasted, and ranks biggest first", () => {
    const fixes = rankCostFixes({
      models: [],
      duplicates: [{ model: "gpt-4o", calls: 40, wastedUsd: 2.5, runs: 9 }],
      retries: [{ model: "claude-sonnet-5-5", calls: 12, wastedUsd: 6.1, runs: 1 }],
    });
    expect(fixes.map((fix) => fix.rule)).toEqual(["retries", "duplicates"]);
    expect(fixes[0].detail).toContain("1 run retried");
    expect(totalSaved(fixes)).toBe(8.6);
  });

  it("drops tiny savings and respects the limit", () => {
    const duplicates = Array.from({ length: 8 }, (_, i) => ({ model: "gpt-4o", calls: 2, wastedUsd: i === 0 ? 0.001 : i, runs: 1 }));
    const fixes = rankCostFixes({ models: [], duplicates, retries: [] }, { limit: 3 });
    expect(fixes).toHaveLength(3);
    expect(fixes.every((fix) => fix.savedUsd >= 0.01)).toBe(true);
  });
});
