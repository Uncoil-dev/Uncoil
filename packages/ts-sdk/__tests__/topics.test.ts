import { afterEach, describe, expect, it, vi } from "vitest";
import { parseCommand } from "../src/cli";
import { fetchTopics, formatTopics } from "../src/topics";
import { fetchCost, formatCost } from "../src/cost";
import { formatStatus, runStatus } from "../src/status";

afterEach(() => vi.unstubAllGlobals());

describe("topics command", () => {
  it("is picked from the first argument", () => {
    expect(parseCommand(["topics", "--json"])).toEqual({ command: "topics", args: ["--json"] });
  });

  it("calls the topics endpoint on the key's region with a Bearer key", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ total: 4, sampled: false, topics: [] })));
    vi.stubGlobal("fetch", fetchMock);
    await fetchTopics({ apiKey: "uncoil_sk_live_us_abc" });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/^https:\/\/[^/]+\/api\/sdk\/topics$/);
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer uncoil_sk_live_us_abc");
  });

  it("surfaces the server's error message", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ error: "Invalid API key" }), { status: 401 }));
    await expect(fetchTopics({ apiKey: "uncoil_sk_live_x" })).rejects.toThrow("Invalid API key");
  });

  it("explains network failures and timeouts instead of surfacing fetch internals", async () => {
    vi.stubGlobal("fetch", async () => { throw new TypeError("fetch failed"); });
    await expect(fetchTopics({ apiKey: "uncoil_sk_live_x", host: "https://example.test" })).rejects.toThrow("Could not reach https://example.test");
    vi.stubGlobal("fetch", async () => { throw new DOMException("timeout", "TimeoutError"); });
    await expect(fetchTopics({ apiKey: "uncoil_sk_live_x", host: "https://example.test" })).rejects.toThrow("timed out");
  });

  it("prints one line per topic with its error rate and sample traces", () => {
    const text = formatTopics({ total: 4, sampled: true, topics: [{ id: "t1", name: "refund order", count: 4, errorRate: 0.25, sampleRunIds: ["r0", "r1"] }] });
    expect(text).toContain("refund order");
    expect(text).toContain("25% errors, e.g. r0, r1");
    expect(text).toContain("newest traces");
  });
});

describe("status command", () => {
  it("is picked from the first argument", () => {
    expect(parseCommand(["status"])).toEqual({ command: "status", args: [] });
  });

  it("reports the masked key, host and accepted key without printing the full key", async () => {
    const key = "uncoil_sk_live_us_xxxxxxxxxxxx";
    const seen: string[] = [];
    const report = await runStatus({
      apiKey: key,
      env: { UNCOIL_PROJECT_ID: "proj_1" },
      fetch: (async (url: string) => { seen.push(url); return new Response(JSON.stringify({ runs: [{}] })); }) as unknown as typeof fetch,
    });
    expect(report).toMatchObject({ ok: true, projectId: "proj_1", region: "us", keyAccepted: true, runsLast24h: 1 });
    expect(seen[0]).toContain("/api/v1/runs");
    const text = formatStatus(report);
    expect(text).toContain("uncoil_sk_live_us_xxxx…");
    expect(text).not.toContain("xxxxxxxxxxxx");
  });

  it("says when the key is rejected, missing or the host is unreachable", async () => {
    const rejected = await runStatus({ apiKey: "uncoil_sk_live_x", env: {}, fetch: (async () => new Response("{}", { status: 401 })) as unknown as typeof fetch });
    expect(rejected).toMatchObject({ ok: false, reachable: true, keyAccepted: false });
    const missing = await runStatus({ env: {}, fetch: (async () => new Response("{}")) as unknown as typeof fetch });
    expect(missing).toMatchObject({ ok: false, reachable: true, keyPrefix: null });
    const down = await runStatus({ apiKey: "uncoil_sk_live_x", env: {}, fetch: (async () => { throw new TypeError("fetch failed"); }) as unknown as typeof fetch });
    expect(down).toMatchObject({ ok: false, reachable: false });
  });
});

describe("cost command", () => {
  const key = "uncoil_sk_live_eu_xxxxxxxxxxxx";
  const body = {
    runId: "run 1", totalUsd: 0.5, wastedUsd: 0.2, wastedShare: 0.4, mostExpensive: null,
    steps: [
      { spanId: "a", name: "search", costUsd: 0.1, share: 0.2, repeated: false },
      { spanId: "b", name: "gpt-4o", costUsd: 0.2, share: 0.4, repeated: false },
      { spanId: "c", name: "gpt-4o", costUsd: 0.2, share: 0.4, repeated: true },
    ],
  };

  it("is picked from the first argument and takes the run id", () => {
    expect(parseCommand(["cost", "run_1", "--json"])).toEqual({ command: "cost", args: ["run_1", "--json"] });
  });

  it("requests the run's cost route with the key and an encoded id", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(body)));
    vi.stubGlobal("fetch", fetchMock);
    await fetchCost("run 1", { apiKey: key, host: "https://example.test" });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://example.test/api/v1/runs/run%201/cost");
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${key}`);
  });

  it("says a missing run is not in this project", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ error: "Run not found" }), { status: 404 }));
    await expect(fetchCost("run_9", { apiKey: key })).rejects.toThrow("Run run_9 was not found in this project.");
  });

  it("lists the costliest steps first and names the waste", () => {
    const out = formatCost(body);
    expect(out).toContain("Run run 1 cost $0.50");
    expect(out.indexOf("gpt-4o")).toBeLessThan(out.indexOf("search"));
    expect(out).toContain("gpt-4o (repeat)");
    expect(out).toContain("Wasted on repeated identical calls: $0.20 (40% of the run)");
  });
});
