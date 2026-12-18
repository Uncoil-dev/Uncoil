// @vitest-environment node
// next/image expects a browser document under the default edge-runtime environment; server rendering here runs in plain Node.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
const useQuery = vi.hoisted(() => vi.fn(() => undefined));
vi.mock("convex/react", async (orig) => ({ ...(await orig<object>()), useMutation: () => async () => {}, useQuery }));
import { useFeedback } from "./feedback";
import { StatusCell } from "./status-cell";
import { copyWithFlag, TracePanel, visibleStepId } from "./trace-panel";

const panel = (extra: { projectId?: string; hasPrev?: boolean; hasNext?: boolean }) => renderToStaticMarkup(createElement(TracePanel, {
  projectId: "p1", runId: "run_1", summary: undefined, view: "tree", onView: () => {}, onClose: () => {}, onFilter: () => {}, onStep: () => {}, ...extra,
}));

describe("TracePanel navigation", () => {
  it("falls back to the visible failure when the selected call is hidden", () => {
    const visible = new Map([["root", {}], ["lookup", {}]]);
    expect(visibleStepId("internal", visible, "lookup")).toBe("lookup");
    expect(visibleStepId("root", visible, "lookup")).toBe("root");
    expect(visibleStepId("internal", visible, null)).toBe("root");
    expect(visibleStepId("internal", new Map(), null)).toBeNull();
  });

  it("disables Previous trace on the first row and Next trace on the last", () => {
    const first = panel({ hasPrev: false, hasNext: true });
    expect(first).toMatch(/aria-label="Previous trace" disabled=""/);
    expect(first).not.toMatch(/aria-label="Next trace" disabled=""/);
    expect(panel({ hasPrev: true, hasNext: false })).toMatch(/aria-label="Next trace" disabled=""/);
  });

  it("offers a star toggle that starts unpressed", () => {
    expect(panel({})).toMatch(/aria-pressed="false" aria-label="Star trace"/);
  });

  it("names the JSON download button", () => {
    expect(panel({})).toContain('aria-label="Download trace as JSON"');
    expect(panel({})).toContain('aria-label="Copy trace as JSON"');
  });

  it("offers Find similar runs on real projects but not the demo", () => {
    expect(panel({})).toContain("Find similar runs");
    expect(panel({ projectId: "demo" })).not.toContain("Find similar runs");
  });

  it("names the JSON Lines download button", () => {
    expect(panel({})).toContain('aria-label="Download trace as JSON Lines"');
  });

  it("opens a demo trace without asking the database about share links", () => {
    // The demo project id is not a database id, so the share-link query rejects it and the page errors.
    useQuery.mockImplementation(() => { throw new Error("ArgumentValidationError: Value does not match validator"); });
    try {
      const html = panel({ projectId: "demo" });
      expect(html).toContain('aria-label="Download trace as JSON"');
      expect(html).not.toContain(">Share<");
    } finally {
      useQuery.mockImplementation(() => undefined);
    }
  });
});

describe("copyWithFlag", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("does not flag Copied when the clipboard write is rejected", async () => {
    vi.stubGlobal("navigator", { clipboard: { writeText: () => Promise.reject(new Error("blocked")) } });
    const flag = vi.fn();
    expect(await copyWithFlag("x", flag)).toBe(false);
    expect(flag).not.toHaveBeenCalled();
  });

  it("flags Copied after a successful write", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("navigator", { clipboard: { writeText: () => Promise.resolve() } });
    const flag = vi.fn();
    expect(await copyWithFlag("x", flag)).toBe(true);
    expect(flag).toHaveBeenCalledWith(true);
    vi.useRealTimers();
  });
});

describe("TracePanel recovered label", () => {
  it("labels a run that completed after errors with the error count, not a try count", async () => {
    const { getFunctionName } = await import("convex/server");
    useQuery.mockImplementation(((ref: Parameters<typeof getFunctionName>[0]) =>
      getFunctionName(ref) === "agentRuns:getByRunIdForViewer" ? { status: "completed", errorCount: 2 } : undefined) as never);
    try {
      const html = panel({});
      expect(html).toContain(">2 failed steps</span>");
      expect(html).toContain("text-[#FF8A8A]");
      expect(html).toContain('title="The run finished, but 2 steps failed along the way"');
    } finally {
      useQuery.mockImplementation(() => undefined);
    }
  });

  it("shows no label for a run that still failed or never errored", async () => {
    const { getFunctionName } = await import("convex/server");
    for (const run of [{ status: "failed", errorCount: 2 }, { status: "completed", errorCount: 0 }, { status: "completed" }]) {
      useQuery.mockImplementation(((ref: Parameters<typeof getFunctionName>[0]) =>
        getFunctionName(ref) === "agentRuns:getByRunIdForViewer" ? run : undefined) as never);
      expect(panel({})).not.toContain("failed steps");
    }
    useQuery.mockImplementation(() => undefined);
  });
});

it("finishes demo status without a score query but waits for a real project", () => {
  function Row({ enabled }: { enabled: boolean }) {
    const feedback = useFeedback(enabled ? "project" : "demo", ["run"], enabled);
    return createElement(StatusCell, { row: { errorCount: 0 }, checksLoaded: feedback.checksLoaded });
  }
  expect(renderToStaticMarkup(createElement(Row, { enabled: false }))).toContain(">done<");
  expect(renderToStaticMarkup(createElement(Row, { enabled: true }))).toContain("Loading check results");
});
