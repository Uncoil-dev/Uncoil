import { afterEach, describe, expect, it, vi } from "vitest";
import { parseCommand } from "../src/cli";
import { formatRun, runTail, type TailRun } from "../src/tail";

afterEach(() => vi.unstubAllGlobals());

const run = (over: Partial<TailRun> = {}): TailRun => ({
  runId: "run_1", name: "support-agent", status: "succeeded", startedAt: "2026-12-04T10:00:00.000Z",
  durationMs: 1234, spanCount: 5, totalCostUsd: 0.0123, totalTokens: 900, firstError: null, ...over,
});

describe("tail command", () => {
  it("is picked from the first argument", () => {
    expect(parseCommand(["tail", "--json"])).toEqual({ command: "tail", args: ["--json"] });
  });

  it("formats a run as one line with status, name, duration, cost and id", () => {
    expect(formatRun(run())).toBe("10:00:00  ok      support-agent  1.2s  $0.0123  run_1");
  });

  it("shows the first error under a failed run", () => {
    expect(formatRun(run({ status: "failed", firstError: "tool timed out" }))).toContain("FAILED  support-agent");
    expect(formatRun(run({ status: "failed", firstError: "tool timed out" }))).toContain("\n          tool timed out");
  });

  it("prints existing runs once, then only runs it has not printed, oldest first, until stopped", async () => {
    const batches = [[run({ runId: "b" }), run({ runId: "a" })], [run({ runId: "c" }), run({ runId: "b" })]];
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ runs: batches[Math.min(fetchMock.mock.calls.length - 1, 1)] })));
    vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController();
    const lines: string[] = [];
    let sleeps = 0;
    await runTail({ apiKey: "uncoil_sk_live_abc" }, {
      out: (line) => lines.push(line),
      sleep: async () => { if (++sleeps === 2) controller.abort(); },
      signal: controller.signal,
    });
    expect(lines.map((l) => l.split(/\s+/).pop())).toEqual(["a", "b", "c"]);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/\/api\/v1\/runs\?/);
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer uncoil_sk_live_abc");
  });

  it("stops with the server's message when the key is rejected", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ error: "Invalid API key" }), { status: 401 }));
    await expect(runTail({ apiKey: "uncoil_sk_live_x" }, { out: () => {}, sleep: async () => {}, signal: new AbortController().signal })).rejects.toThrow("Invalid API key");
  });
});
