import { beforeEach, describe, expect, it, vi } from "vitest";
import { inngest } from "@/lib/inngest";
import type { RunLabelRow } from "@/lib/run-labels";
import { labelProjectRuns, labelRunsNow, projectsToLabel, runSummaryFromSpans, LABEL_BATCH, MAX_BATCHES } from "./run-labels";

const redis = vi.hoisted(() => ({ values: new Map<string, string>(), up: true }));
vi.mock("@/lib/redis-cache", () => ({
  getStrings: async (keys: string[]) => keys.map((key) => (redis.up ? redis.values.get(key) ?? null : null)),
  setStrings: async () => {},
  claimOnce: async (key: string) => {
    if (!redis.up) throw new Error("REDIS_URL is not set");
    return !redis.values.has(key) && Boolean(redis.values.set(key, "1"));
  },
}));
const counts = vi.hoisted(() => ({ rows: [] as { projectId: string; steps: number }[] }));
vi.mock("@/lib/tinybird", () => ({ projectStepCounts: async () => counts.rows }));
beforeEach(() => { redis.values.clear(); redis.up = true; });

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

const run = (runId: string, steps = 1, ready = true) => ({ runId, steps, ready, failed: false, startedAt: at(0) });
const check = async () => {};
const okSpans = async (runId: string) => [{ spanId: runId, spanType: "tool_call", toolName: "search", output: "ok", createdAt: at(0) }];

describe("labelProjectRuns", () => {
  it("keeps what an AI check found when the run is labelled again, unless the rules find something", async () => {
    const saved: Array<Partial<RunLabelRow>> = [];
    const flagged: string[] = [];
    await labelProjectRuns("p1", {
      runs: async () => [run("wrong", 3), run("fine"), run("failed")],
      spans: async (runId) => (runId === "failed" ? [{ spanId: "x", spanType: "error", errorType: "HTTPError", createdAt: at(0) }] : okSpans(runId)),
      aiLabels: async (runIds) => ["wrong", "failed"].filter((runId) => runIds.includes(runId)).map((runId) => ({ runId, evidence: "Your AI check: refused", evidenceSpanId: "end" })),
      flag: async (runIds) => { flagged.push(...runIds); },
      save: async (rows) => { saved.push(...rows); },
      check,
    });
    expect(saved[0]).toMatchObject({ runId: "wrong", failureType: "possible_wrong_answer", failureSource: "ai_check", evidence: "Your AI check: refused", evidenceSpanId: "end", steps: 3 });
    expect(saved[1]).toMatchObject({ runId: "fine", failureType: "" });
    expect(saved[2]!.failureSource).not.toBe("ai_check");
    expect(flagged).toEqual(["wrong"]);
  });

  it("labels the ready runs with the step count they were listed with, and leaves the others waiting", async () => {
    const saved: string[][] = [];
    let asked = 0;
    const result = await labelProjectRuns("p1", {
      runs: async (limit) => { asked = limit; return [run("r1", 4), run("deleted"), run("open", 2, false)]; },
      spans: async (runId) => (runId === "deleted" ? [] : [{ spanId: `${runId}-a`, spanType: "tool_call", toolName: "search", errorType: "HTTPError", createdAt: at(0) }]),
      save: async (rows) => { saved.push(rows.map((row) => `${row.runId}:${row.failureType}:${row.status}:${row.steps}`)); },
      check,
    });
    expect(asked).toBe(LABEL_BATCH * MAX_BATCHES);
    expect(saved).toEqual([["r1:tool_error:failed:4"]]);
    expect(result).toEqual({ labelled: 1, settled: false });
  });

  it("saves a batch at a time and is settled only when the whole list fitted in one pass", async () => {
    const sizes: number[] = [];
    const deps = (n: number) => ({ runs: async () => Array.from({ length: n }, (_, i) => run(`r${i}`)), spans: okSpans, save: async (rows: unknown[]) => { sizes.push(rows.length); }, check });
    expect(await labelProjectRuns("p1", deps(LABEL_BATCH + 1))).toEqual({ labelled: LABEL_BATCH + 1, settled: true });
    expect(sizes).toEqual([LABEL_BATCH, 1]);
    expect((await labelProjectRuns("p1", deps(LABEL_BATCH * MAX_BATCHES))).settled).toBe(false);
  });

  it("lets a failed save throw so the runs stay unlabelled and are picked up next pass", async () => {
    const deps = { runs: async () => [run("r1")], spans: okSpans, save: async () => { throw new Error("Could not save run labels: 500"); }, check };
    await expect(labelProjectRuns("p1", deps)).rejects.toThrow(/500/);
  });

  it.each(["read", "saved"])("counts the other runs, and the bad one as failed, when one run can't be %s", async (what) => {
    const saved: string[] = [];
    const deps = {
      runs: async () => [{ ...run("bad", 3), failed: true }, run("good")],
      spans: async (runId: string) => { if (what === "read" && runId === "bad") throw new Error("too large"); return okSpans(runId); },
      save: async (rows: RunLabelRow[]) => {
        if (what === "saved" && rows.some((row) => row.runId === "bad" && row.failureType !== "other_error")) throw new Error("400");
        saved.push(...rows.map((row) => `${row.runId}:${row.status}:${row.steps}:${row.createdAt}`));
      },
      check,
    };
    expect(await labelProjectRuns("p1", deps)).toEqual({ labelled: 2, settled: true });
    expect(saved).toEqual([`bad:failed:3:${at(0)}`, `good:completed:1:${at(0)}`]);
  });

  it("reports only runs whose answer looks wrong, and still saves the labels when the report fails", async () => {
    const saved: string[] = [], reported: string[][] = [];
    const deps = {
      runs: async () => [run("lied"), run("fine"), run("broke")],
      spans: async (runId: string) => runId === "fine" ? okSpans(runId)
        : runId === "broke" ? [{ spanId: "b", spanType: "tool_call", toolName: "search", errorType: "HTTPError", createdAt: at(0) }]
        : [{ spanId: "l", spanType: "llm_call", input: "refund me", output: "I've refunded your order.", createdAt: at(0) }],
      save: async (rows: RunLabelRow[]) => { saved.push(...rows.map((row) => row.runId)); },
      flag: async (runIds: string[]) => { reported.push(runIds); throw new Error("down"); },
      check,
    };
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    await labelProjectRuns("p1", deps);
    expect(reported).toEqual([["lied"], ["lied"]]);
    expect(saved).toEqual(["lied", "fine", "broke"]);
  });

  it("stops without writing plain labels while storage is down", async () => {
    const save = vi.fn(async () => {});
    const deps = { runs: async () => [run("r1")], spans: async () => { throw new Error("503"); }, save, check: async () => { throw new Error("ClickHouse returned 503"); } };
    await expect(labelProjectRuns("p1", deps)).rejects.toThrow("ClickHouse returned 503");
    expect(save).not.toHaveBeenCalled();
  });
});

describe("when labelling runs", () => {
  it("skips a project whose steps did not change since it was settled, and none without Redis", async () => {
    counts.rows = [{ projectId: "idle", steps: 10 }, { projectId: "grown", steps: 11 }, { projectId: "new", steps: 1 }];
    redis.values.set("labels:settled:idle", "10").set("labels:settled:grown", "10");
    expect((await projectsToLabel()).map((project) => project.projectId)).toEqual(["grown", "new"]);
    redis.up = false;
    expect(await projectsToLabel()).toHaveLength(3);
  });

  it("queues one job however often an open page asks, and never throws", async () => {
    const send = vi.spyOn(inngest, "send").mockResolvedValue({ ids: [] });
    await labelRunsNow("p1");
    await labelRunsNow("p1");
    expect(send).toHaveBeenCalledTimes(1);
    redis.up = false;
    await expect(labelRunsNow("p1")).resolves.toBeUndefined();
  });
});
