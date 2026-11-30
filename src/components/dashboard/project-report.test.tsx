import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const queries: Array<{ name: string; args: unknown }> = [];

vi.mock("convex/react", () => ({
  useQuery: (ref: { name?: string }, args: unknown) => {
    queries.push({ name: String(ref?.name ?? ""), args });
    return undefined;
  },
}));
vi.mock("convex/_generated/api", () => ({
  api: {
    projects: { getProjectManagementSummary: { name: "summary" } },
    alerts: { listByProject: { name: "alerts" } },
  },
}));
vi.mock("@/hooks/use-project-stats", () => ({
  useProjectStats: () => ({ stats: null, loading: true }),
}));

import { ProjectReport, formatReportPeriod } from "./project-report";

describe("ProjectReport", () => {
  beforeEach(() => {
    queries.length = 0;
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
});
