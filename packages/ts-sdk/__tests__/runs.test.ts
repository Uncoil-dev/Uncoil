import { afterEach, describe, expect, it, vi } from "vitest";
import { parseCommand } from "../src/cli";
import { fetchRuns, formatRuns, parseSince } from "../src/runs";
import { fetchUserCosts, formatUserCosts, monthRange } from "../src/users";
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

describe("users costs command", () => {
  const key = "uncoil_sk_live_xxxxxxxxxxxx";

  it("is picked from the first argument", () => {
    expect(parseCommand(["users", "costs", "--csv"])).toEqual({ command: "users", args: ["costs", "--csv"] });
  });

  it("turns a month into its first and last day, and rejects ones that are not real months", () => {
    expect(monthRange("2026-11")).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(monthRange("2024-02")).toEqual({ from: "2024-02-01", to: "2024-02-29" });
    expect(monthRange("2026-12")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect([monthRange("2026-13"), monthRange("2026-1"), monthRange("nov")]).toEqual([null, null, null]);
  });

  it("prints one row per user, most expensive first, with a total and a label for runs without a user", () => {
    const out = formatUserCosts({ from: "2026-11-01", to: "2026-11-30", truncated: false, users: [
      { endUserId: "user_a", costUsd: 0.5, runs: 3, failedRuns: 1 },
      { endUserId: null, costUsd: 0.25, runs: 2, failedRuns: 0 },
      { endUserId: "user_b", costUsd: 1.25, runs: 10, failedRuns: 2 },
    ] }).split("\n");
    expect(out[0]).toBe("Cost per user, 2026-11-01 to 2026-11-30 (UTC)");
    expect(out[2]).toMatch(/^user_b\s+\$1\.2500\s+10\s+2$/);
    expect(out[4]).toMatch(/^\(no user\)\s+\$0\.2500\s+2\s+0$/);
    expect(out.at(-1)).toMatch(/^Total\s+\$2\.0000\s+15\s+3$/);
    expect(formatUserCosts({ from: "2026-11-01", to: "2026-11-30", truncated: false, users: [] })).toContain("No runs in this range.");
    expect(formatUserCosts({ from: "2026-11-01", to: "2026-11-30", truncated: true, users: [] })).toContain("shorter range");
  });

  it("asks the API for a month as a date range, and for CSV text with --csv", async () => {
    const fetchMock = vi.fn(async () => new Response("endUserId,costUsd,runs,failedRuns\nuser_a,0.5,3,1\n"));
    vi.stubGlobal("fetch", fetchMock);
    const csv = await fetchUserCosts({ apiKey: key, month: "2026-11", csv: true });
    expect(csv).toBe("endUserId,costUsd,runs,failedRuns\nuser_a,0.5,3,1\n");
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(new URL(url).pathname).toBe("/api/v1/users/costs");
    expect(Object.fromEntries(new URL(url).searchParams)).toEqual({ from: "2026-11-01", to: "2026-11-30", format: "csv" });
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${key}`);
  });

  it("leaves the range to the API when none is given and passes --from/--to through", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ from: "a", to: "b", truncated: false, users: [] })));
    vi.stubGlobal("fetch", fetchMock);
    await fetchUserCosts({ apiKey: key });
    await fetchUserCosts({ apiKey: key, from: "2026-10-01", to: "2026-10-15" });
    const params = fetchMock.mock.calls.map((call) => Object.fromEntries(new URL((call as unknown as [string])[0]).searchParams));
    expect(params).toEqual([{ format: "json" }, { from: "2026-10-01", to: "2026-10-15", format: "json" }]);
  });

  it("explains bad ranges and API errors in plain words", async () => {
    await expect(fetchUserCosts({ apiKey: key, month: "2026-13" })).rejects.toThrow("--month");
    await expect(fetchUserCosts({ apiKey: key, month: "2026-11", from: "2026-11-01" })).rejects.toThrow("either --month or --from");
    await expect(fetchUserCosts({ apiKey: key, from: "2026-11-01" })).rejects.toThrow("--from and --to");
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ error: "Invalid query." }), { status: 422 }));
    await expect(fetchUserCosts({ apiKey: key, from: "2026-01-01", to: "2026-12-31" })).rejects.toThrow("Invalid query.");
  });
});
