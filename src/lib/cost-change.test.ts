import { describe, expect, it } from "vitest";
import { contextGrowth, explainChange, type WindowStats } from "./cost-change";

const base = (over: Partial<WindowStats> = {}): WindowStats => ({
  runs: 200, costUsd: 20, runLatencyP50Ms: 3000, successRunLatencyP95Ms: 9000,
  models: [{ model: "gpt-4o", calls: 600, costUsd: 20, inputTokens: 600_000, outputTokens: 120_000, avgLatencyMs: 1200 }],
  tools: [{ tool: "search", calls: 400 }],
  retriedCalls: 10, retriedCostUsd: 0.3, loopRuns: 0,
  releases: [{ release: "v1", runs: 200, costUsd: 20, avgRunLatencyMs: 3200 }],
  ...over,
});

describe("explainChange", () => {
  it("reports no change for a healthy window with ordinary noise", () => {
    const after = base({ costUsd: 21, successRunLatencyP95Ms: 9500 });
    expect(explainChange(base(), after).status).toBe("no-change");
  });

  it("refuses to explain a jump from too few runs", () => {
    const report = explainChange(base(), base({ runs: 12, costUsd: 9 }));
    expect(report.status).toBe("insufficient-data");
  });

  it("names a model that was not handling calls before and prices it from recorded spend", () => {
    const after = base({
      costUsd: 50,
      models: [
        { model: "gpt-4o", calls: 100, costUsd: 4, inputTokens: 100_000, outputTokens: 20_000, avgLatencyMs: 1200 },
        { model: "gpt-6-astra", calls: 500, costUsd: 46, inputTokens: 500_000, outputTokens: 100_000, avgLatencyMs: 2000 },
      ],
    });
    const report = explainChange(base(), after);
    if (report.status !== "changed") throw new Error("expected a change");
    const f = report.findings.find((x) => x.kind === "model-switch")!;
    expect(f.confidence).toBe("measured");
    // 46/200 on the new model, minus the 16/200 that left gpt-4o: the net change per run.
    expect(f.usdPerRun).toBeCloseTo(46 / 200 - 16 / 200, 5);
  });

  it("shares the spend that left a model across several new models instead of netting it from each", () => {
    const after = base({
      costUsd: 54,
      models: [
        { model: "gpt-4o", calls: 100, costUsd: 4, inputTokens: 100_000, outputTokens: 20_000, avgLatencyMs: 1200 },
        { model: "gpt-6-astra", calls: 300, costUsd: 30, inputTokens: 300_000, outputTokens: 60_000, avgLatencyMs: 1200 },
        { model: "other-new", calls: 200, costUsd: 20, inputTokens: 200_000, outputTokens: 40_000, avgLatencyMs: 1200 },
      ],
    });
    const report = explainChange(base(), after);
    if (report.status !== "changed") throw new Error("expected a change");
    const switches = report.findings.filter((x) => x.kind === "model-switch");
    expect(switches).toHaveLength(2);
    expect(switches.every((f) => f.estimated && f.confidence === "suspected")).toBe(true);
    const total = switches.reduce((s, f) => s + (f.usdPerRun ?? 0), 0);
    expect(total).toBeCloseTo(report.costPerRunAfter - report.costPerRunBefore, 5);
  });

  it("flags longer calls on the same model as token growth from input", () => {
    const after = base({ costUsd: 36, models: [{ model: "gpt-4o", calls: 600, costUsd: 36, inputTokens: 1_500_000, outputTokens: 120_000, avgLatencyMs: 1500 }] });
    const report = explainChange(base(), after);
    if (report.status !== "changed") throw new Error("expected a change");
    const f = report.findings.find((x) => x.kind === "token-growth")!;
    expect(f.detail).toContain("repeated context");
    expect(report.findings.some((x) => x.kind === "model-switch")).toBe(false);
  });

  it("attributes a new release only when an older release in the same window is the control", () => {
    const after = base({
      costUsd: 36,
      releases: [
        { release: "v1", runs: 100, costUsd: 10, avgRunLatencyMs: 3200, firstSeenMs: 0, lastSeenMs: 100 },
        { release: "v2", runs: 100, costUsd: 26, avgRunLatencyMs: 3300, firstSeenMs: 20, lastSeenMs: 100 },
      ],
    });
    const report = explainChange(base(), after);
    if (report.status !== "changed") throw new Error("expected a change");
    const f = report.findings.find((x) => x.kind === "release")!;
    expect(f.confidence).toBe("measured");
    expect(f.usdPerRun).toBeCloseTo(0.26 - 0.1, 5);
  });

  it("only suspects the release when no older release runs in the new window", () => {
    const after = base({ costUsd: 36, releases: [{ release: "v2", runs: 200, costUsd: 36, avgRunLatencyMs: 3300 }] });
    const report = explainChange(base(), after);
    if (report.status !== "changed") throw new Error("expected a change");
    expect(report.findings.find((x) => x.kind === "release")!.confidence).toBe("suspected");
  });

  it("calls slower calls a provider problem only when output per call is unchanged", () => {
    const slow = base({ successRunLatencyP95Ms: 14_000, models: [{ model: "gpt-4o", calls: 600, costUsd: 20, inputTokens: 600_000, outputTokens: 120_000, avgLatencyMs: 2400 }] });
    const report = explainChange(base(), slow);
    if (report.status !== "changed") throw new Error("expected a change");
    expect(report.findings.map((x) => x.kind)).toContain("provider-latency");
    const longer = base({ successRunLatencyP95Ms: 14_000, models: [{ model: "gpt-4o", calls: 600, costUsd: 20, inputTokens: 600_000, outputTokens: 240_000, avgLatencyMs: 2400 }] });
    const second = explainChange(base(), longer);
    if (second.status !== "changed") throw new Error("expected a change");
    expect(second.findings.map((x) => x.kind)).not.toContain("provider-latency");
    expect(second.findings.map((x) => x.kind)).toContain("slow-success");
  });

  it("reports retry cost and loops without pricing the loop", () => {
    const after = base({ costUsd: 40, retriedCalls: 120, retriedCostUsd: 9, loopRuns: 14 });
    const report = explainChange(base(), after);
    if (report.status !== "changed") throw new Error("expected a change");
    expect(report.findings.find((x) => x.kind === "retries")!.usdPerRun).toBeCloseTo(9 / 200 - 0.3 / 200, 5);
    expect(report.findings.find((x) => x.kind === "agent-loop")!.usdPerRun).toBeNull();
  });

  it("does not call a release the cause when the older release stopped before it started", () => {
    const after = base({
      costUsd: 36,
      releases: [
        { release: "v1", runs: 100, costUsd: 10, avgRunLatencyMs: 3200, firstSeenMs: 0, lastSeenMs: 40 },
        { release: "v2", runs: 100, costUsd: 26, avgRunLatencyMs: 3300, firstSeenMs: 50, lastSeenMs: 100 },
      ],
    });
    const report = explainChange(base(), after);
    if (report.status !== "changed") throw new Error("expected a change");
    expect(report.findings.find((x) => x.kind === "release")!.confidence).toBe("suspected");
  });

  it("applies the same control rule to prompt versions", () => {
    const after = base({
      costUsd: 36,
      promptVersions: [
        { release: "p1", runs: 100, costUsd: 10, avgRunLatencyMs: 3200, firstSeenMs: 0, lastSeenMs: 100 },
        { release: "p2", runs: 100, costUsd: 26, avgRunLatencyMs: 3300, firstSeenMs: 10, lastSeenMs: 100 },
      ],
    });
    const before = base({ promptVersions: [{ release: "p1", runs: 200, costUsd: 20, avgRunLatencyMs: 3200 }] });
    const report = explainChange(before, after);
    if (report.status !== "changed") throw new Error("expected a change");
    expect(report.findings.find((x) => x.kind === "prompt-version")!.confidence).toBe("measured");
  });

  it("ignores a rare tool that appears during a cost jump", () => {
    const after = base({ costUsd: 36, tools: [{ tool: "search", calls: 400 }, { tool: "create_shipment", calls: 8 }, { tool: "get_order", calls: 40 }] });
    const report = explainChange(base(), after);
    if (report.status !== "changed") throw new Error("expected a change");
    expect(report.findings.filter((x) => x.kind === "tool-calls")).toEqual([]);
  });

  it("names a tool whose own p95 rose even when whole runs stayed flat", () => {
    const before = base({ tools: [{ tool: "vector_search", calls: 300, p95LatencyMs: 1200 }] });
    const after = base({ tools: [{ tool: "vector_search", calls: 300, p95LatencyMs: 9000 }] });
    const report = explainChange(before, after);
    if (report.status !== "changed") throw new Error("expected a change");
    expect(report.findings[0].kind).toBe("tool-latency");
    expect(explainChange(before, base({ tools: [{ tool: "vector_search", calls: 300, p95LatencyMs: 1300 }] })).status).toBe("no-change");
  });

  const slowModel = (avgLatencyMs: number, outputTokens = 120_000) => [{ model: "gpt-4o", calls: 600, costUsd: 20, inputTokens: 600_000, outputTokens, avgLatencyMs }];
  const slowTool = (p95LatencyMs: number) => [{ tool: "vector_search", calls: 300, p95LatencyMs }];

  it("reports a slower tool and a slower model together without clearing the model", () => {
    const before = base({ tools: slowTool(1200) });
    const after = base({ successRunLatencyP95Ms: 16_000, tools: slowTool(9000), models: slowModel(2600) });
    const report = explainChange(before, after);
    if (report.status !== "changed") throw new Error("expected a change");
    const kinds = report.findings.map((x) => x.kind);
    expect(kinds).toContain("tool-latency");
    expect(kinds).toContain("provider-latency");
    expect(report.findings.map((x) => x.detail).join(" ")).not.toMatch(/not the model/);
  });

  it("still names a slower model when a slower tool is the only thing that moved whole-run time", () => {
    const before = base({ tools: slowTool(1200) });
    const after = base({ tools: slowTool(9000), models: slowModel(2600) });
    const report = explainChange(before, after);
    if (report.status !== "changed") throw new Error("expected a change");
    expect(report.findings.map((x) => x.kind)).toEqual(expect.arrayContaining(["tool-latency", "provider-latency"]));
  });

  it("does not blame the model for a slower tool when model calls kept their speed", () => {
    const report = explainChange(base({ tools: slowTool(1200) }), base({ tools: slowTool(9000), successRunLatencyP95Ms: 15_000 }));
    if (report.status !== "changed") throw new Error("expected a change");
    expect(report.findings.map((x) => x.kind)).not.toContain("provider-latency");
  });

  it("does not call a slower model a provider issue when its answers got longer, even with a slow tool", () => {
    const report = explainChange(base({ tools: slowTool(1200) }), base({ tools: slowTool(9000), models: slowModel(2600, 300_000), successRunLatencyP95Ms: 16_000 }));
    if (report.status !== "changed") throw new Error("expected a change");
    expect(report.findings.map((x) => x.kind)).not.toContain("provider-latency");
  });
});

describe("contextGrowth", () => {
  const rows = (f: (turn: number) => number) => Array.from({ length: 20 }, (_, i) => ({ turn: 13 + i, calls: 100, avgInputTokens: f(13 + i) }));
  it("finds input tokens that climb in a line with the turn number", () => {
    const g = contextGrowth(rows((t) => 800 * t + 900));
    expect(g!.tokensPerTurn).toBeCloseTo(800, 0);
    expect(g!.ratio).toBeGreaterThan(2);
  });
  it("says nothing for flat or noisy input sizes", () => {
    expect(contextGrowth(rows(() => 5000))).toBeNull();
    expect(contextGrowth(rows((t) => 5000 + ((t * 7919) % 13) * 400))).toBeNull();
  });
  it("needs enough calls per turn", () => {
    expect(contextGrowth(rows((t) => 800 * t).map((r) => ({ ...r, calls: 3 })))).toBeNull();
  });
});
