import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const queries: Array<{ name: string; args: unknown }> = [];
let queryResults: Record<string, unknown> = {};
let statsResult: { stats: unknown; loading: boolean } = { stats: null, loading: true };

function readQuery(ref: { name?: string }, args: unknown) {
  queries.push({ name: String(ref?.name ?? ""), args });
  return queryResults[String(ref?.name ?? "")];
}
vi.mock("convex/react", () => ({ useQuery: readQuery }));
vi.mock("@/hooks/use-refreshed-query", () => ({
  useRefreshedQuery: (ref: { name?: string }, args: unknown) => ({ data: readQuery(ref, args), refresh: () => {} }),
}));
vi.mock("convex/_generated/api", () => ({
  api: {
    projects: { getProjectManagementSummary: { name: "summary" } },
    alerts: { listByProject: { name: "alerts" } },
  },
}));
vi.mock("@/hooks/use-project-stats", () => ({
  useProjectStats: () => statsResult,
}));

import { ProjectReport, formatReportPeriod } from "./project-report";

describe("ProjectReport", () => {
  beforeEach(() => {
    queries.length = 0;
    queryResults = {};
    statsResult = { stats: null, loading: true };
  });

  it("limits the summary totals to the same 30 days as the model and tool lists", () => {
    renderToStaticMarkup(createElement(ProjectReport, { projectId: "p1" }));
    const summary = queries.find((q) => q.name === "summary");
    expect(summary?.args).toMatchObject({ projectId: "p1", days: 30 });
  });

  it("labels the 30 day window the report covers with its start and end dates", () => {
    const now = new Date(2026, 10, 30, 12);
    expect(formatReportPeriod(now, 30)).toBe("Oct 31, 2026 - Nov 30, 2026");
  });

  it("formats span counts with separators and a singular form", () => {
    queryResults = {
      summary: {
        project: { name: "Demo" },
        totals: { totalRuns: 1, failedRuns: 1, totalCostUsd: 0, totalSpans: 1 },
        recentRuns: [
          { _id: "r1", runId: "run-1", status: "failed", spanCount: 1, totalCostUsd: 0 },
          { _id: "r2", runId: "run-2", status: "failed", spanCount: 12345, totalCostUsd: 0 },
        ],
      },
      alerts: [],
    };
    statsResult = {
      loading: false,
      stats: { modelCosts: [{ modelId: "m", spanCount: 1, totalCostUsd: 0 }], toolCosts: [] },
    };
    const html = renderToStaticMarkup(createElement(ProjectReport, { projectId: "p1" }));
    expect(html).toContain(">1 span<");
    expect(html).toContain(">12,345 spans<");
    expect(html).not.toContain("1 spans");
  });

  it("says when a cost is unknown, and keeps a real $0", () => {
    queryResults = {
      summary: {
        project: { name: "Demo" },
        totals: { totalRuns: 1, failedRuns: 1, totalCostUsd: 0.5, unknownCostSteps: 2, totalSpans: 1 },
        recentRuns: [{ _id: "r1", runId: "run-1", status: "failed", spanCount: 1, totalCostUsd: 0, unknownCostSteps: 2 }],
      },
      alerts: [],
    };
    statsResult = {
      loading: false,
      stats: { modelCosts: [{ modelId: "local", spanCount: 1, totalCostUsd: 0, unknownCostSteps: 0 }, { modelId: "secret", spanCount: 1, totalCostUsd: 0, unknownCostSteps: 2 }], toolCosts: [] },
    };
    const html = renderToStaticMarkup(createElement(ProjectReport, { projectId: "p1" }));
    expect(html).toContain("$0.5000 + unknown");
    expect(html.match(/cost unknown/g)).toHaveLength(2);
    expect(html).toContain("$0.0000");
  });
});
