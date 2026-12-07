import { afterEach, describe, expect, it, vi } from "vitest";
import { parseCommand, parseCheckArgs } from "../src/cli";
import { formatCheck, runCheck } from "../src/check-command";

afterEach(() => vi.unstubAllGlobals());

const apiRun = (over: Record<string, unknown> = {}) => ({ runId: "r", name: "agent", status: "succeeded", startedAt: "2026-12-07T00:00:00.000Z", durationMs: 1000, spanCount: 3, totalCostUsd: 0.01, totalTokens: 10, firstError: null, ...over });

describe("check command", () => {
  it("is picked from the first argument", () => {
    expect(parseCommand(["check", "--release", "v1"])).toEqual({ command: "check", args: ["--release", "v1"] });
  });

  it("reads thresholds and filters from the arguments", () => {
    expect(parseCheckArgs(["--release", "v1", "--since", "2h", "--max-fail-rate", "0.1", "--max-p95", "5000", "--max-avg-cost", "0.05", "--max-cost-per-run", "1", "--allow-empty", "--allow-missing"])).toEqual({
      release: "v1", sinceMinutes: 120, thresholds: { maxFailRate: 0.1, maxP95Latency: 5000, maxAvgCost: 0.05, maxCostPerRun: 1, passWhenNoRuns: true, allowMissing: true },
    });
  });

  it("rejects a bad value or an unknown option as a usage error", () => {
    expect(parseCheckArgs(["--max-fail-rate", "2"])).toHaveProperty("error");
    expect(parseCheckArgs(["--since", "soon"])).toHaveProperty("error");
    expect(parseCheckArgs(["--nope"])).toHaveProperty("error");
    expect(parseCheckArgs([])).toHaveProperty("error");
  });

  it("fetches every page of runs for the release and fails when a limit is broken", async () => {
    const pages = [{ runs: [apiRun(), apiRun({ status: "failed" })], next_cursor: "c2" }, { runs: [apiRun()], next_cursor: null }];
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(pages[fetchMock.mock.calls.length - 1])));
    vi.stubGlobal("fetch", fetchMock);
    const result = await runCheck({ apiKey: "uncoil_sk_live_xxxxxxxxxxxx", release: "v1.4.0", sinceMinutes: 60, thresholds: { maxFailRate: 0.1 } });
    expect(result.pass).toBe(false);
    expect(result.runs).toBe(3);
    const urls = fetchMock.mock.calls.map((c) => String((c as unknown[])[0]));
    expect(urls[0]).toContain("release=v1.4.0");
    expect(urls[0]).toContain("sinceMinutes=60");
    expect(urls[1]).toContain("cursor=c2");
    expect(formatCheck(result)).toContain("FAIL");
    expect(formatCheck(result)).toContain("fail rate");
  });

  it("passes when the runs are within limits", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ runs: [apiRun()], next_cursor: null })));
    const result = await runCheck({ apiKey: "uncoil_sk_live_xxxxxxxxxxxx", release: "v1", sinceMinutes: 60, thresholds: { maxFailRate: 0.5 } });
    expect(result.pass).toBe(true);
    expect(formatCheck(result)).toContain("PASS");
  });

  it("fails a latency limit when the runs carry no duration, and passes with allowMissing", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ runs: [apiRun({ durationMs: null })], next_cursor: null })));
    const base = { apiKey: "uncoil_sk_live_xxxxxxxxxxxx", release: "v1", sinceMinutes: 60 };
    const failed = await runCheck({ ...base, thresholds: { maxP95Latency: 100 } });
    expect(failed.pass).toBe(false);
    expect(formatCheck(failed)).toContain("no data");
    expect((await runCheck({ ...base, thresholds: { maxP95Latency: 100, allowMissing: true } })).pass).toBe(true);
  });

  it("throws the server's message when the key is rejected", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ error: "Invalid API key" }), { status: 401 }));
    await expect(runCheck({ apiKey: "uncoil_sk_live_xxxxxxxxxxxx", release: "v1", sinceMinutes: 60, thresholds: {} })).rejects.toThrow("Invalid API key");
  });
});
