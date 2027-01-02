import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OpenFailure, ProjectNumbers, ProjectsOverview } from "@/lib/projects-overview";

const page = vi.hoisted(() => ({ overview: undefined as unknown, error: null as unknown, search: "", alerts: [] as unknown[] }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(page.search), usePathname: () => "/dashboard/projects" }));
vi.mock("convex/_generated/api", () => ({ api: { alerts: { listNeedingAttention: "alerts" }, billing: { getMyUsage: "usage" }, projectActivity: { lastActivity: "activity" } } }));
vi.mock("convex/react", () => ({ useQuery: (name: string) => (name === "alerts" ? page.alerts : { planTier: "team", spans: 236000, truncated: false, projects: 2, maxProjects: 10, status: null, billingProjectId: "p0" }) }));
vi.mock("@/components/auth/auth-identity-context", () => ({ useAuthIdentity: () => "me:org" }));
vi.mock("@/hooks/use-projects-overview", () => ({ useProjectsOverview: () => ({ data: page.overview, error: page.error, loading: false, revalidate: () => {} }) }));
vi.mock("@/hooks/use-cached-json", () => ({ useCachedJson: () => ({ data: undefined, loading: false }) }));

const { HubPage } = await import("./hub-page");

const now = Date.parse("2026-12-25T11:40:00Z");
const period = { runs: 0, failed: 0, costUsd: 0, unknownCostSteps: 0, medianMs: null };
const row = (projectId: string, extra: Partial<ProjectNumbers> = {}): ProjectNumbers =>
  ({ ...period, projectId, slots: [0, 0], failedSlots: [0, 0], before: null, month: { costUsd: 0, unknownCostSteps: 0 }, model: "", last: null, onlyTests: false, ...extra });
const last = (state: "failed" | "finished") => ({ runId: "r1", at: "2026-12-25T11:30:00Z", state, steps: 3, preview: "Where is my order?", name: "agent" });
const failure: OpenFailure = { id: "e1", step: "search_orders", timedOut: true, runs: 25, users: 20, lastSeen: "", projects: [{ projectId: "p0", runs: 22, since: "2026-12-25T10:52:00Z" }, { projectId: "p1", runs: 3, since: null }], sample: { projectId: "p0", runId: "bad/1", spanId: "s" } };
const overview = (extra: Partial<ProjectsOverview>): ProjectsOverview => ({ now, range: "24h", quietDay: false, slots: [now - 7_200_000, now - 3_600_000], projects: [], totals: { ...period, before: null }, failures: [], ...extra });
const projects = (n: number, ownerId = "me") => Array.from({ length: n }, (_, i) => ({ _id: `p${i}`, name: `agent-${i}`, ownerId }));
const text = (n = 2, ownerId?: string) => renderToStaticMarkup(<HubPage projects={projects(n, ownerId)} />);
const plain = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

beforeEach(() => Object.assign(page, { overview: undefined, error: null, search: "", alerts: [] }));

describe("All projects page", () => {
  it("leads with the failure behind the most failed runs and links to its run", () => {
    page.overview = overview({ failures: [failure], projects: [row("p0", { runs: 100, failed: 22, last: last("failed") }), row("p1", { runs: 40, failed: 3 })], totals: { ...period, runs: 140, failed: 25, before: { ...period, runs: 120, failed: 4 } } });
    const html = text();
    expect(plain(html)).toMatch(/search_orders is timing out/);
    // One of the projects already had this failure before, so no start time is given.
    expect(plain(html)).toMatch(/25 runs failed at this step in the last 24 hours ?: 22 in agent-0 and 3 in agent-1 ?\. 20 of your users were hit/);
    expect(html).toContain('href="/dashboard/p0/runs/bad%2F1"');
    expect(html).toContain(">Open the run</a>");
    expect(html).not.toContain("Copy fix");
  });

  it("gives a single failure a time, not a start", () => {
    page.overview = overview({ failures: [{ ...failure, runs: 1, users: 0, projects: [{ projectId: "p0", runs: 1, since: "2026-12-25T10:52:00Z" }] }], projects: [row("p0", { runs: 9, failed: 1, last: last("failed") }), row("p1")] });
    expect(plain(text())).toMatch(/1 run failed at this step at \d\d:\d\d in agent-0/);
    expect(plain(text())).toMatch(/Fails at search_orders at \d\d:\d\d/);
  });

  it("calls a project silent only when it ran a lot the day before", () => {
    const silent = (runs: number) => overview({ projects: [row("p0", { runs: 5, last: last("finished") }), row("p1", { before: { ...period, runs } })] });
    page.overview = silent(3);
    expect(plain(text())).toContain("Nothing failed in the last 24 hours.");
    page.overview = silent(40);
    expect(plain(text())).toContain("agent-1 stopped sending runs.");
  });

  it("shows an open alert when nothing failed, and one calm line when there is none", () => {
    page.overview = overview({ projects: [row("p0", { runs: 5, last: last("finished") }), row("p1")] });
    expect(plain(text())).toContain("Nothing failed in the last 24 hours.");
    page.alerts = [{ projectId: "p0", projectName: "agent-0", runId: "r7", message: "One run cost $2.10" }];
    expect(text()).toContain('href="/dashboard/p0/runs/r7"');
  });

  it("offers setup to a project without runs, and folds quiet ones only when there are many", () => {
    const quiet = (n: number) => overview({ projects: Array.from({ length: n }, (_, i) => row(`p${i}`, i ? {} : { runs: 5, last: last("finished") })) });
    page.overview = quiet(10);
    expect(text(10)).toContain('href="/dashboard/p9/quickstart"');
    page.overview = quiet(12);
    expect(plain(text(12))).toContain("11 quiet projects");
    page.search = "q=agent-9";
    expect(text(12)).toContain('href="/dashboard/p9/quickstart"');
  });

  it("leaves the plan out when a project is on someone else's", () => {
    page.overview = overview({ projects: [row("p0"), row("p1")] });
    expect(text()).toContain("Spans this month");
    expect(text(2, "someone")).not.toContain("Spans this month");
  });

  it("still lists the projects when the numbers cannot be read", () => {
    page.error = new Error("down");
    expect(text()).toContain("Could not load the numbers.");
    expect(text()).toContain('href="/dashboard/p1"');
    // The shell hides its own menu row on this page, so the way to the menu has to be there in every state.
    expect(text()).toContain('aria-label="Open menu"');
  });
});
