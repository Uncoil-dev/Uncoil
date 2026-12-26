import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { GroupRow } from "@/lib/tinybird-groups";
import { FailureMeter, NoUserHint, UsersView, failureSummary, userRunsHref } from "./users-view";
import type { GroupView } from "./group-view";

// The time picker asks Convex for the plan; the page look does not depend on it.
vi.mock("convex/react", () => ({ useQuery: () => undefined }));

const row = (runs: number, failedRuns: number) => ({ id: "user-1", runs, failedRuns }) as GroupRow;

describe("Users failure rate", () => {
  it("shows a small but real failure rate instead of rounding it to 0%", () => {
    const html = renderToStaticMarkup(<FailureMeter row={row(300, 1)} />);
    expect(html).toContain("0.3%");
    expect(html).toContain('aria-label="0.3% of runs failed"');
    expect(html).not.toMatch(/>0%</);
    expect(failureSummary(row(300, 1))).toBe("0.3% failed");
    expect(failureSummary(row(5000, 1))).toBe("<0.1% failed");
  });

  it("keeps the no-failures wording when nothing failed", () => {
    expect(renderToStaticMarkup(<FailureMeter row={row(300, 0)} />)).toContain(">0%<");
    expect(failureSummary(row(300, 0))).toBe("no failures");
  });
});

describe("Users without a user id", () => {
  it("shows their runs and cost with a link to the docs", () => {
    const html = renderToStaticMarkup(<NoUserHint untagged={{ runs: 6, failedRuns: 1, totalCostUsd: 2.5 }} />);
    expect(html).toContain("(no user)");
    expect(html).toContain("6 runs");
    expect(html).toContain("Runs sent without a user id");
    expect(html).toContain('href="/docs/tags-and-metadata#set-the-customer-and-chat-for-each-request"');
  });
});

describe("Users row link", () => {
  it("opens Tracing filtered to the user, with the id encoded twice", () => {
    expect(userRunsHref("/dashboard/p1", "a b/c")).toBe("/dashboard/p1/tracing?endUserId=a%2520b%252Fc&range=90d");
  });
});

describe("Users page look", () => {
  it("uses the dark dashboard palette like every other dashboard page, not cream paper", () => {
    const users = [{ ...row(12, 3), totalCostUsd: 1.2, others: 2, inputTokens: 10, outputTokens: 5, lastSeenAt: "2026-12-12 10:00:00", topModel: "gpt-4o-mini" }] as GroupRow[];
    const view = {
      kind: "user", projectId: "p1", basePath: "/dashboard/p1", query: {}, update: () => {}, data: { rows: users }, rows: users,
      stats: { groups: 1, runs: 12, failedRuns: 3, groupsWithErrors: 1, totalCostUsd: 1.2, tokens: 15 }, total: 1, page: 0, pageSize: 50, pageCount: 1,
      sort: "totalCostUsd", direction: "desc", loading: false, error: null, load: () => {}, isLive: true, fixedWindow: false, refresh: () => {},
      exportCsv: () => {}, now: 0, clock: 0, setNow: () => {}, draft: "", setDraft: () => {}, searchRef: { current: null }, filters: [],
      clearFilters: () => {}, selected: null, selectedRow: null, fresh: new Set(), selectIndex: () => {}, open: () => {},
    } as unknown as GroupView;
    const html = renderToStaticMarkup(<UsersView view={view} />);
    expect(html).toContain("bg-[#0B0D10]");
    expect(html).not.toMatch(/bg-\[#ECEAE3\]|#55534a|#d3d0c1/i);
  });
});

describe("Users spend shares", () => {
  it("measures the bar and the row against the same total", () => {
    const users = [{ ...row(1, 0), totalCostUsd: 2, others: 1, inputTokens: 0, outputTokens: 0, lastSeenAt: "2026-12-12 10:00:00", topModel: "" }] as GroupRow[];
    const view = {
      kind: "user", basePath: "/dashboard/p1", query: {}, data: { rows: users }, rows: users, stats: { groups: 60, runs: 60, failedRuns: 0, groupsWithErrors: 0, totalCostUsd: 20, tokens: 0 },
      total: 60, page: 0, pageSize: 50, pageCount: 2, sort: "totalCostUsd", direction: "desc", filters: [], selected: null, fresh: new Set(), clock: 0, draft: "", searchRef: { current: null },
    } as unknown as GroupView;
    const html = renderToStaticMarkup(<UsersView view={view} />);
    expect(html).toContain('aria-label="Cost share: user-1 10%"');
    expect(html).toContain("10% of user spend");
    // Runs without a user id are outside the base, so the sentence must not claim all spend.
    expect(html).toContain("of spend with a user id comes from");
    expect(html).toContain("Everyone else 90%");
  });
});
