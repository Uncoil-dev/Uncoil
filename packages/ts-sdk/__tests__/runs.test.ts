import { afterEach, describe, expect, it, vi } from "vitest";
import { parseCommand } from "../src/cli";
import { fetchRuns, formatRuns, parseSince } from "../src/runs";
import type { TailRun } from "../src/tail";

afterEach(() => vi.unstubAllGlobals());

const run = (over: Partial<TailRun> = {}): TailRun => ({
  runId: "run_1", name: "support-agent", status: "succeeded", startedAt: "2026-12-04T10:00:00.000Z",
  durationMs: 1234, spanCount: 5, totalCostUsd: 0.0123, totalTokens: 900, firstError: null, ...over,
});

describe("runs command", () => {
  it("is picked from the first argument", () => {
    expect(parseCommand(["runs", "--failed"])).toEqual({ command: "runs", args: ["--failed"] });
  });

  it("reads look-back windows and rejects ones the API refuses", () => {
    expect([parseSince("30m"), parseSince("24h"), parseSince("7d")]).toEqual([30, 1440, 10080]);
    expect([parseSince("8d"), parseSince("0m"), parseSince("soon")]).toEqual([null, null, null]);
  });

  it("formats a run per line and trims a long first error under a failed run", () => {
    const out = formatRuns([run(), run({ runId: "run_2", status: "failed", firstError: `boom ${"x".repeat(200)}` })]);
    const [ok, failed, error] = out.split("\n");
    expect(ok).toBe("2026-12-04 10:00  ok         1.2s  $0.0123  run_1  support-agent");
    expect(failed).toContain("FAILED");
    expect(error.length).toBeLessThanOrEqual(102);
    expect(error.endsWith("…")).toBe(true);
    expect(formatRuns([])).toBe("No runs in this window.");
  });

  it("asks the runs API for failed runs in the window and returns them", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ runs: [run()] })));
    vi.stubGlobal("fetch", fetchMock);
    const runs = await fetchRuns({ apiKey: "uncoil_sk_live_xxxxxxxxxxxx", failed: true, since: "2h", limit: 5 });
    expect(runs).toHaveLength(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(Object.fromEntries(new URL(url).searchParams)).toEqual({ limit: "5", sinceMinutes: "120", status: "failed" });
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer uncoil_sk_live_xxxxxxxxxxxx");
  });

  it("explains bad options and rejected keys in plain words", async () => {
    await expect(fetchRuns({ apiKey: "k", limit: 50 })).rejects.toThrow("--limit");
    await expect(fetchRuns({ apiKey: "k", since: "x" })).rejects.toThrow("--since");
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ error: "Invalid API key" }), { status: 401 }));
    await expect(fetchRuns({ apiKey: "uncoil_sk_live_x" })).rejects.toThrow("Invalid API key");
  });
});
