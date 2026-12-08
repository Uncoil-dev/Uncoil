import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { GroupRow } from "@/lib/tinybird-groups";
import { FailureMeter, failureSummary } from "./users-view";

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
