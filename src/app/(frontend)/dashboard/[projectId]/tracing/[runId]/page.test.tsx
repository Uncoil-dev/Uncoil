import { describe, expect, it, vi } from "vitest";
import TracingDetailPage from "./page";

// The explorer is a client component backed by live data; this test only reads what the page passes to it.
vi.mock("@/components/dashboard/tracing/tracing-explorer", () => ({ TracingExplorer: () => null }));

describe("shared trace link page", () => {
  it("opens the trace list over 90 days so older traces keep their row", async () => {
    const page = await TracingDetailPage({ params: Promise.resolve({ projectId: "p1", runId: "run%2F45" }) });
    expect(page.props.initialQuery).toEqual({ range: "90d", trace: "run/45" });
  });

  it("opens the list instead of failing when the link has a malformed percent sequence", async () => {
    const page = await TracingDetailPage({ params: Promise.resolve({ projectId: "p1", runId: "run%E0%A4%A" }) });
    expect(page.props.initialQuery.trace).toBe("run%E0%A4%A");
  });

  it("trims whitespace around a pasted trace id", async () => {
    const page = await TracingDetailPage({ params: Promise.resolve({ projectId: "p1", runId: "%20run_45%0A" }) });
    expect(page.props.initialQuery.trace).toBe("run_45");
  });
});
