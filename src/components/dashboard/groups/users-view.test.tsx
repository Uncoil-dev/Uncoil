import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { GroupRow } from "@/lib/tinybird-groups";
import { FailureMeter, NoUserHint, failureSummary, userRunsHref } from "./users-view";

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
    expect(html).toContain('href="/docs/tags-and-metadata"');
  });
});

describe("Users row link", () => {
  it("opens Tracing filtered to the user, with the id encoded twice", () => {
    expect(userRunsHref("/dashboard/p1", "a b/c")).toBe("/dashboard/p1/tracing?endUserId=a%2520b%252Fc&range=90d");
  });
});
