// @vitest-environment node
// Pictures use next/image, which needs plain Node server rendering here.
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { getFunctionName, type FunctionReference } from "convex/server";
import { expect, it, vi } from "vitest";

const live: string[] = [];
const followed: string[] = [];

vi.mock("convex/react", () => ({
  useQuery: (fn: FunctionReference<"query">, args: unknown) => { if (args !== "skip") live.push(getFunctionName(fn)); return undefined; },
  useQueries: (queries: Record<string, unknown>) => { followed.push(...Object.keys(queries)); return {}; },
  useMutation: () => async () => null,
  useAction: () => async () => null,
  useConvex: () => ({ query: async () => null }),
  useConvexAuth: () => ({ isAuthenticated: true, isLoading: false }),
}));
vi.mock("@/lib/auth-client", () => ({ authClient: { useSession: () => ({ data: null, isPending: false }), useActiveOrganization: () => ({ data: null, refetch: () => {} }) } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => "/dashboard/p1", useParams: () => ({ projectId: "p1" }), useSearchParams: () => new URLSearchParams() }));

const { ProjectReport } = await import("@/components/dashboard/project-report");
const { BillingPlan } = await import("@/components/dashboard/billing-plan");
const { DailyUsageChart } = await import("@/components/dashboard/daily-usage-chart");
const { HubPage } = await import("@/components/dashboard/hub/hub-page");
const { AlertsWorkspace } = await import("@/components/dashboard/alerts/alerts-workspace");
const { BudgetsPanel } = await import("@/components/dashboard/alerts/budgets-panel");
const { DashboardAssistant } = await import("@/components/dashboard/assistant/assistant-panel");

const { useMonthlyUsage } = await import("./use-monthly-usage");
function MonthlyUsageProbe() {
  useMonthlyUsage("p1");
  return null;
}

/** Queries that add up many runs. Pages refresh them about once a minute instead of keeping them live. */
const READS_MANY_RUNS = ["alertRules:overview", "projects:getProjectManagementSummary", "projects:getHubSummaries", "billing:getDailyUsage", "budgets:overview"];

it.each<[string, ReactNode]>([
  ["the report", <ProjectReport key="1" projectId="p1" />],
  ["the plan page", <BillingPlan key="3" projectId="p1" />],
  ["the daily usage chart", <DailyUsageChart key="4" projectId="p1" />],
  ["the projects overview", <HubPage key="5" projects={[{ _id: "p1", name: "One", ownerId: null }]} />],
  ["the alerts page", <AlertsWorkspace key="6" projectId="p1" />],
  ["the budgets page", <BudgetsPanel key="8" projectId="p1" />],
  ["the assistant", <DashboardAssistant key="7" />],
])("%s holds no live subscription to a query that reads many runs", (_, page) => {
  live.length = 0;
  renderToStaticMarkup(page);
  expect(live.filter((name) => READS_MANY_RUNS.includes(name))).toEqual([]);
});

it("month totals over many runs do not reload whenever a step arrives, and the plan page does not read runs at all", () => {
  live.length = followed.length = 0;
  renderToStaticMarkup(<><ProjectReport projectId="p1" /><DailyUsageChart projectId="p1" /><BillingPlan projectId="p1" /></>);
  expect(followed).toEqual([]);
  expect(live).toContain("projects:getProject");
});

it("the monthly usage follows the project's plan, so an upgrade clears a paused notice while no data comes in", () => {
  live.length = 0;
  renderToStaticMarkup(<MonthlyUsageProbe />);
  expect(live).toContain("projects:getProjectById");
});
