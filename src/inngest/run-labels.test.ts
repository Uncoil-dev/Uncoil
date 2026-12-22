import { describe, expect, it } from "vitest";
import { labelProjectRuns, runSummaryFromSpans, LABEL_BATCH, MAX_BATCHES } from "./run-labels";

const at = (second: number) => new Date(Date.UTC(2026, 11, 9, 12, 0, second)).toISOString();

describe("runSummaryFromSpans", () => {
  it("treats a run whose last closing step is run_end as finished after a retry", () => {
    const spans = [{ spanId: "a", spanType: "error", errorType: "HTTPError", createdAt: at(0) }, { spanId: "b", spanType: "run_end", createdAt: at(2) }];
    expect(runSummaryFromSpans(spans).status).toBe("completed");
    expect(runSummaryFromSpans([spans[1], { ...spans[0], createdAt: at(3) }]).status).toBe("failed");
  });

  it("calls a run without a closing step failed only when its last step to end failed", () => {
    const step = (spanId: string, second: number, errorType = "", spanType = "tool") => ({ spanId, parentSpanId: "00000000000000aa", spanType, errorType, createdAt: at(second), latencyMs: 100 });
    expect(runSummaryFromSpans([step("a", 0), step("b", 1, "HTTPError")]).status).toBe("failed");
    expect(runSummaryFromSpans([step("b", 1, "HTTPError"), step("c", 2)]).status).toBe("completed");
    expect(runSummaryFromSpans([step("b", 1, "HTTPError"), step("c", 1)]).status).toBe("failed");
    // OpenTelemetry stores a failed step inside a run as an error step, which does not end the run. The SDKs' error step does.
    expect(runSummaryFromSpans([step("00000000000000bb", 1, "HTTPError", "error"), step("00000000000000cc", 2)]).status).toBe("completed");
    expect(runSummaryFromSpans([step("sdk-step", 1, "HTTPError", "error"), step("c", 2)]).status).toBe("failed");
  });

  it("reads the Spend Guard stop from its guard_stop step and ignores unknown values", () => {
    const guard = (primitive: string) => [{ spanId: "g", spanType: "tool_call", toolName: "guard_stop", metadata: JSON.stringify({ primitive }), createdAt: at(0) }];
    expect(runSummaryFromSpans(guard("cost_cap")).guardStop).toBe("cost_cap");
    expect(runSummaryFromSpans(guard("other")).guardStop).toBeUndefined();
    expect(runSummaryFromSpans([{ spanId: "g", spanType: "tool_call", toolName: "guard_stop", metadata: "not json" }]).guardStop).toBeUndefined();
  });
});

describe("labelProjectRuns", () => {
  it("labels each listed run once and saves them in one batch", async () => {
    const saved: string[][] = [];
    let asked = 0;
    const result = await labelProjectRuns("p1", {
      runIds: async (limit) => { asked = limit; return ["r1", "r2", "empty"]; },
      spans: async (runId) => (runId === "empty" ? [] : [{ spanId: `${runId}-a`, spanType: "tool_call", toolName: "search", errorType: "HTTPError", createdAt: at(0) }]),
      save: async (rows) => { saved.push(rows.map((row) => `${row.runId}:${row.failureType}:${row.status}`)); },
    });
    expect(asked).toBe(LABEL_BATCH);
    expect(result).toEqual({ labelled: 2 });
    expect(saved).toEqual([["r1:tool_error:failed", "r2:tool_error:failed"]]);
  });

  it("keeps taking full batches until one comes back short, up to the cap", async () => {
    let calls = 0;
    const full = Array.from({ length: LABEL_BATCH }, (_, i) => `r${i}`);
    const deps = {
      runIds: async () => (++calls < 3 ? full : ["last"]),
      spans: async (runId: string) => [{ spanId: runId, spanType: "tool_call", toolName: "search", output: "ok", createdAt: at(0) }],
      save: async () => {},
    };
    expect(await labelProjectRuns("p1", deps)).toEqual({ labelled: 2 * LABEL_BATCH + 1 });
    calls = 0;
    expect((await labelProjectRuns("p1", { ...deps, runIds: async () => { calls++; return full; } })).labelled).toBe(MAX_BATCHES * LABEL_BATCH);
    expect(calls).toBe(MAX_BATCHES);
  });

  it("lets a failed save throw so the runs stay unlabelled and are picked up next pass", async () => {
    const deps = { runIds: async () => ["r1"], spans: async () => [], save: async () => { throw new Error("Could not save run labels: 500"); } };
    await expect(labelProjectRuns("p1", deps)).rejects.toThrow(/500/);
  });
});
