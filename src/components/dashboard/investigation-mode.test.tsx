import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

let mockRuns: unknown[] | undefined = [];
vi.mock("convex/react", () => ({ useQuery: () => mockRuns }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/dashboard/p1/investigate",
  useRouter: () => ({ replace: () => undefined }),
  useSearchParams: () => new URLSearchParams(),
}));

import { InvestigationMode } from "./investigation-mode";

const render = () => renderToStaticMarkup(createElement(InvestigationMode, { projectId: "p1" }));

describe("InvestigationMode accessibility", () => {
  it("shows an empty state instead of an empty trace selector when there are no runs", () => {
    mockRuns = [];
    const html = render();
    expect(html).not.toContain("<select");
    expect(html).toContain("No runs to investigate yet");
  });

  it("names the evidence controls and announces copy results", () => {
    mockRuns = [{ runId: "run_1", status: "failed", startedAt: "2026-01-01", totalCostUsd: 0, spanCount: 1 }];
    const html = render();
    expect(html).toContain('aria-label="Evidence type"');
    expect(html).toContain('aria-label="Evidence note"');
    expect(html).toContain('role="status"');
  });
});
