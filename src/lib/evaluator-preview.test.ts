import { describe, expect, it } from "vitest";
import { estimateWeekly, pickPreviewRuns, type PreviewRun } from "./evaluator-preview";

const run = (id: string, over: Partial<PreviewRun> = {}): PreviewRun => ({ runId: id, modelId: "gpt-4o", errorCount: 0, spanCount: 4, inputPreview: "q", outputPreview: "a", ...over });

describe("pickPreviewRuns", () => {
  const runs = [run("a"), run("b", { errorCount: 2 }), run("c", { modelId: "claude-sonnet" }), run("d", { errorCount: 1, modelId: "claude-sonnet" })];
  it("keeps only failed runs for a failed-only rule", () => expect(pickPreviewRuns(runs, { when: "failed" }).map((r) => r.runId)).toEqual(["b", "d"]));
  it("applies the model filter without caring about case", () => expect(pickPreviewRuns(runs, { when: "every", modelContains: "CLAUDE" }).map((r) => r.runId)).toEqual(["c", "d"]));
  it("stops at five runs", () => expect(pickPreviewRuns(Array.from({ length: 9 }, (_, i) => run(String(i))), undefined)).toHaveLength(5));
});

describe("estimateWeekly", () => {
  const recent = [run("a", { spanCount: 2 }), run("b", { spanCount: 6 })];
  it("grades every step of a sampled share of runs and prices the judge", () => {
    const e = estimateWeekly({ weeklyRuns: 1000, recent, trigger: { when: "every" }, sampleRate: 0.1, judge: true, model: "gpt-4o-mini" });
    expect(e.gradesPerWeek).toBe(400);
    expect(e.costPerWeekUsd).toBeCloseTo(400 * (1200 * 0.00000015 + 120 * 0.0000006), 6);
  });
  it("applies the daily cap and says so", () => {
    const e = estimateWeekly({ weeklyRuns: 1000, recent, trigger: { when: "run_end", dailyLimit: 10 }, sampleRate: 1, judge: true });
    expect(e).toMatchObject({ gradesPerWeek: 70, capped: true });
  });
  it("costs nothing for code rules or the project's own key", () => {
    expect(estimateWeekly({ weeklyRuns: 500, recent, trigger: { when: "run_end" }, sampleRate: 1, judge: false }).costPerWeekUsd).toBe(0);
    expect(estimateWeekly({ weeklyRuns: 500, recent, trigger: { when: "run_end" }, sampleRate: 1, judge: true, ownKey: true }).costPerWeekUsd).toBe(0);
  });
});
