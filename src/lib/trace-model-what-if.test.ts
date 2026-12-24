import { describe, expect, it } from "vitest";
import { retiredModelNote } from "@/lib/retired-models";
import { callCost, getModel } from "@/lib/tools/models";
import { modelWhatIf } from "./trace-model-what-if";

describe("modelWhatIf", () => {
  const big = getModel("gpt-5.5")!;
  const call = { modelId: "gpt-5.5", inputTokens: 10_000, outputTokens: 2_000, costUsd: callCost(big, 10_000, 2_000) };

  it("re-prices summed token counts on cheaper models, cheapest first", () => {
    const { currentUsd, rows } = modelWhatIf([call, call]);
    expect(currentUsd).toBeCloseTo(callCost(big, 20_000, 4_000), 10);
    expect(rows).toHaveLength(3);
    expect(rows[0].costUsd).toBeCloseTo(callCost(rows[0].model, 20_000, 4_000), 10);
    expect(rows.map((r) => r.costUsd)).toEqual([...rows.map((r) => r.costUsd)].sort((a, b) => a - b));
    expect(rows[0].savingsUsd).toBeCloseTo(currentUsd - rows[0].costUsd, 10);
  });

  it("never offers a retired model", () => {
    const offered = modelWhatIf([call], 20).rows.map((row) => row.model.id);
    expect(offered).toContain("gpt-6-luna");
    expect(offered.filter((id) => retiredModelNote(id))).toEqual([]);
  });

  it("leaves out unknown models and counts them, and offers nothing when already cheapest", () => {
    const unknown = modelWhatIf([call, { modelId: "in-house-v1", inputTokens: 500, outputTokens: 50, costUsd: 0.01 }]);
    expect(unknown.skippedCalls).toBe(1);
    expect(unknown.currentUsd).toBeCloseTo(call.costUsd, 10);
    const nano = getModel("gpt-5-nano")!;
    const cheap = modelWhatIf([{ modelId: "gpt-5-nano", inputTokens: 1000, outputTokens: 100, costUsd: callCost(nano, 1000, 100) }]);
    expect(cheap.rows.every((r) => r.model.id !== "gpt-5-nano")).toBe(true);
    expect(modelWhatIf([{ modelId: "gpt-5.5" }]).rows).toEqual([]);
  });
});
