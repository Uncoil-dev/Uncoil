import { afterEach, describe, expect, it, vi } from "vitest";
import { parseCommand } from "../src/cli";
import { formatSimulation, repeatStopShare, runGuardSimulate, simulateGuard } from "../src/guard-simulate";
import type { TailRun } from "../src/tail";

afterEach(() => vi.unstubAllGlobals());

const run = (runId: string, totalCostUsd: number, spanCount: number): TailRun => ({
  runId, name: "support-agent", status: "succeeded", startedAt: "2026-12-04T10:00:00.000Z",
  durationMs: 1000, spanCount, totalCostUsd, totalTokens: 100, firstError: null,
});

describe("guard simulate", () => {
  it("is picked from the first argument", () => {
    expect(parseCommand(["guard", "simulate", "--max-cost", "2"])).toEqual({ command: "guard", args: ["simulate", "--max-cost", "2"] });
  });

  it("counts runs over the cost cap and sums the spend after the cap", () => {
    const result = simulateGuard([run("a", 10, 10), run("b", 1, 5), run("c", 4, 8)], { maxCostUsd: 2 });
    expect(result.runs).toBe(3);
    expect(result.stopped).toBe(2);
    expect(result.avoidedUsd).toBeCloseTo(8 + 2);
    expect(result.costliest.map((stop) => stop.runId)).toEqual(["a", "c"]);
  });

  it("stops a run at whichever limit comes first and keeps only the three costliest", () => {
    const result = simulateGuard([run("a", 10, 100), run("b", 8, 100), run("c", 6, 100), run("d", 4, 100)], { maxCostUsd: 9, maxSteps: 50 });
    expect(result.stopped).toBe(4);
    expect(result.costliest).toHaveLength(3);
    expect(result.costliest[0]).toMatchObject({ runId: "a", reason: "step limit", avoidedUsd: 5 });
  });

  it("reports nothing to stop when every run is within the rules", () => {
    expect(formatSimulation(simulateGuard([run("a", 1, 3)], { maxCostUsd: 5, maxSteps: 10 }))).toBe("Would have stopped 0 of 1 runs, estimated spend avoided $0.00.");
  });

  it("reads runs page by page up to the requested count", async () => {
    const pages = [{ runs: [run("a", 5, 1), run("b", 5, 1)], next_cursor: "c1" }, { runs: [run("c", 5, 1), run("d", 5, 1)], next_cursor: "c2" }];
    const fetchMock = vi.fn(async (_url: string) => new Response(JSON.stringify(pages[fetchMock.mock.calls.length - 1])));
    vi.stubGlobal("fetch", fetchMock);
    const result = await runGuardSimulate({ apiKey: "uncoil_sk_live_xxxxxxxxxxxx", host: "https://example.test", maxCostUsd: 1, last: 3 });
    expect(result.runs).toBe(3);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][0]).toContain("cursor=c1");
  });

  it("asks for a rule and surfaces a rejected key", async () => {
    await expect(runGuardSimulate({ apiKey: "uncoil_sk_live_xxxxxxxxxxxx" })).rejects.toThrow("Give at least one rule");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "Invalid API key" }), { status: 401 })));
    await expect(runGuardSimulate({ apiKey: "uncoil_sk_live_xxxxxxxxxxxx", maxSteps: 5 })).rejects.toThrow("Invalid API key");
  });

  it("stops a run on the call after the allowed repeats, ignoring key order and spacing", () => {
    const call = (input: string, toolName: string | null = "search") => ({ toolName, input });
    const spans = [call('{"q":"a","n":1}'), call('{"n":1,  "q":"a"}'), call('{"q":"b"}'), call("model reply", null), call('{"q":"a","n":1}'), call('{"q":"a","n":1}')];
    expect(repeatStopShare(spans, 3)).toBe(5 / 6);
    expect(repeatStopShare(spans, 4)).toBe(1);
  });

  it("reads spans for long runs and counts avoided spend from the repeating call", async () => {
    const spans = Array.from({ length: 10 }, () => ({ toolName: "search", input: '{"q":"same"}' }));
    const fetchMock = vi.fn(async (url: string) => new Response(JSON.stringify(url.includes("/spans") ? { spans } : { runs: [run("long", 10, 10), run("short", 10, 2)], next_cursor: null })));
    vi.stubGlobal("fetch", fetchMock);
    const result = await runGuardSimulate({ apiKey: "uncoil_sk_live_xxxxxxxxxxxx", host: "https://example.test", maxRepeat: 3 });
    expect(fetchMock.mock.calls.filter(([url]) => String(url).includes("/spans"))).toHaveLength(1);
    expect(result.costliest).toMatchObject([{ runId: "long", reason: "repeat", avoidedUsd: 7 }]);
  });
});
