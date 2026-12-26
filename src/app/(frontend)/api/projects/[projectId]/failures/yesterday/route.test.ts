// @vitest-environment node
// Runs only against a disposable local ClickHouse; see src/lib/fix-check.test.ts for the variables.
import { describe, expect, it, vi } from "vitest";
import { dailyWindows } from "@/lib/daily-failures";

vi.mock("@/lib/project-route-access", () => ({ denyProjectAccess: async () => null }));
vi.mock("@/lib/convex-server", () => ({ getAuthedConvexClient: async () => ({ query: async () => ({}) }) }));

const url = process.env.CLICKHOUSE_URL;
if (url && (!["127.0.0.1", "localhost"].includes(new URL(url).hostname) || process.env.CLICKHOUSE_DATABASE !== "tracify_preview")) {
  throw new Error("Use a disposable local ClickHouse and explicitly set CLICKHOUSE_DATABASE=tracify_preview");
}

describe.skipIf(!url)("GET failures/yesterday against ClickHouse", () => {
  it("lists only problems that ended a run, while the totals still count every run", async () => {
    const { ingestSpanRows } = await import("@/lib/tinybird");
    const { GET } = await import("./route");
    const project = `proj_briefing_${Date.now()}`;
    const { yesterday, before } = dailyWindows();
    const run = (runId: string, dayMs: number, error: string, end: "run_end" | "error") => [
      { spanId: `${runId}-step`, runId, projectId: project, spanType: "tool", toolName: "search", parentSpanId: `${runId}-root`, errorType: "Timeout", errorMessage: error, latencyMs: 10, createdAt: new Date(dayMs + 3_600_000).toISOString() },
      { spanId: `${runId}-root`, runId, projectId: project, spanType: end, latencyMs: 9000, createdAt: new Date(dayMs + 3_600_000).toISOString() },
    ];
    await ingestSpanRows([
      ...run("saved", yesterday.fromMs, "saved by a retry", "run_end"),
      ...run("broke", yesterday.fromMs, "really broke", "error"),
      ...run("saved-before", before.fromMs, "really broke", "run_end"),
    ] as unknown as Parameters<typeof ingestSpanRows>[0]);
    const response = await GET(new Request("http://localhost/") as never, { params: Promise.resolve({ projectId: project }) });
    const digest = await response.json();
    expect(digest.groups.map((group: { sample: string; change: string }) => [group.sample, group.change])).toEqual([["really broke", "new"]]);
    expect(digest).toMatchObject({ totalGroups: 1, summary: { traces: 2, failureRate: 0.5 } });
  });
});
