import { describe, expect, it } from "vitest";
import { savingsTips, type CodingAgentTotals } from "./coding-agents";

const base: CodingAgentTotals = {
  costUsd: 100, sessions: 10, turns: 200, people: 3, modelCalls: 400, inputTokens: 40_000_000, outputTokens: 400_000,
  cacheReadTokens: 32_000_000, cacheWriteTokens: 2_000_000, toolCalls: 900, toolErrors: 2, bigContextCalls: 10,
};
const none = { models: [], sessions: [], failingTools: [] };
const ids = (tips: ReturnType<typeof savingsTips>) => tips.map((tip) => tip.id);

describe("savingsTips", () => {
  it("says nothing when the numbers give no reason to", () => {
    expect(savingsTips(base, none)).toEqual([]);
  });

  it("prices short Opus answers at Sonnet's list price", () => {
    const [tip] = savingsTips(base, { ...none, models: [{ key: "claude-opus-5-5-20261101", costUsd: 60, shortCostUsd: 20, calls: 300 }] });
    // Opus 5.5 lists $20 per million output tokens and Sonnet 5.5 $10, so half of the $20 is saved.
    expect(tip.id).toBe("model");
    expect(tip.savingUsd).toBeCloseTo(10);
    expect(tip.detail).toContain("$20.00");
  });

  it("skips the model tip for Sonnet spend and unknown models", () => {
    const models = [{ key: "claude-sonnet-5-5", costUsd: 60, shortCostUsd: 50, calls: 300 }, { key: "opus-local", costUsd: 9, shortCostUsd: 9, calls: 3 }];
    expect(savingsTips(base, { ...none, models })).toEqual([]);
  });

  it("flags long conversations, a cold cache, one costly session and a failing tool", () => {
    const totals = { ...base, bigContextCalls: 200, cacheReadTokens: 8_000_000 };
    const tips = savingsTips(totals, { ...none, sessions: [{ key: "s1", costUsd: 45, count: 40, detail: "" }], failingTools: [{ key: "Bash", costUsd: 0, count: 23, detail: "300" }] });
    expect(ids(tips)).toEqual(["compact", "cache", "session", "tool"]);
    expect(tips[0].detail).toContain("50%");
    expect(tips[1].detail).toContain("20%");
    expect(tips[3].detail).toContain("Bash failed 23 times");
  });

  it("does not blame the cache when the agent sends no cache numbers", () => {
    expect(savingsTips({ ...base, cacheReadTokens: 0, cacheWriteTokens: 0 }, none)).toEqual([]);
  });
});
