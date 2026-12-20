// @vitest-environment node
// next/image expects a browser document under the default edge-runtime environment; server rendering here runs in plain Node.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
const useQuery = vi.hoisted(() => vi.fn(() => undefined));
vi.mock("convex/react", async (orig) => ({ ...(await orig<object>()), useMutation: () => async () => {}, useQuery }));
import { useFeedback } from "./feedback";
import { FixBox } from "./fix-box";
import { StatusCell } from "./status-cell";
import { copyWithFlag, graphFixResolver, keepSpans, sameSpans, stepFixPrompt, TracePanel, visibleStepId } from "./trace-panel";
import { cardFixStep } from "./trace-views";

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

describe("stepFixPrompt", () => {
  const step = (spanId: string, at: number, over: Record<string, string> = {}) => ({
    spanId, spanType: "tool_call", input: "q", output: "", modelId: "", toolName: spanId, parentSpanId: "root",
    errorType: "", errorMessage: "", createdAt: `2026-01-01T00:00:0${at}.000Z`, ...over,
  });
  const run = [
    step("root", 0, { spanType: "agent", parentSpanId: "", toolName: "" }),
    step("search_docs", 1, { errorType: "HTTPError", errorMessage: "404 on docs" }),
    step("send_email", 2, { errorType: "SMTPError", errorMessage: "mailbox full" }),
  ];

  it("hands the selected second failure to the editor instead of the first", () => {
    const fix = stepFixPrompt(run, "send_email", "search_docs");
    expect(fix?.stepId).toBe("send_email");
    expect(fix?.prompt).toContain("SMTPError: mailbox full");
    expect(fix?.prompt).not.toContain("404 on docs");
  });

  it("keeps the first problem when the selected step is recovered or did not fail", () => {
    const retried = [...run, step("send_email_retry", 3, { toolName: "send_email" })];
    expect(stepFixPrompt(retried, "send_email", "search_docs")?.stepId).toBe("search_docs");
    expect(stepFixPrompt(run, "root", "search_docs")?.stepId).toBe("search_docs");
  });

  it("gives each failed graph card the prompt for its own step, built only when the link is used", () => {
    const built: string[] = [];
    const fix = graphFixResolver(run, (stepId, prompt) => { built.push(stepId); return `fix:${stepId}:${(prompt.split("## Error")[1] ?? "").split("##")[0].includes("mailbox full") ? "smtp" : (prompt.split("## Error")[1] ?? "").split("##")[0].includes("404 on docs") ? "http" : "?"}`; });
    expect(built).toEqual([]);
    expect(fix.hrefFor(cardFixStep(["send_email"], "search_docs", fix.stepIds)!)).toBe("fix:send_email:smtp");
    expect(fix.hrefFor(cardFixStep(["search_docs"], "send_email", fix.stepIds)!)).toBe("fix:search_docs:http");
    expect(cardFixStep(["root"], "send_email", fix.stepIds)).toBeUndefined();
    fix.hrefFor("send_email");
    expect(built).toEqual(["send_email", "search_docs"]);
  });

  it("leaves a recovered failure's card without a Fix link and prefers the selected call in a merged card", () => {
    const retried = [...run, step("send_email_retry", 3, { toolName: "send_email" })];
    const fix = graphFixResolver(retried, (stepId) => `fix:${stepId}`);
    expect([...fix.stepIds]).toEqual(["search_docs"]);
    expect(fix.hrefFor("send_email")).toBeUndefined();
    const both = new Set(["a", "b"]);
    expect(cardFixStep(["a", "b"], "b", both)).toBe("b");
    expect(cardFixStep(["a", "b"], "other", both)).toBe("a");
  });
});

describe("span change detection", () => {
  const base = { spanId: "a", parentSpanId: "", spanType: "tool", createdAt: "2026-01-01T00:00:00Z", latencyMs: 5, costUsd: 0, output: "aaaa", tags: ["x"] };

  it("detects same-length output replacements and changed identities", () => {
    const current = [base];
    expect(sameSpans(current, [{ ...base, output: "bbbb" }])).toBe(false);
    expect(keepSpans(current, [{ ...base, output: "bbbb" }])[0]!.output).toBe("bbbb");
    expect(sameSpans(current, [{ ...base, spanId: "b" }])).toBe(false);
    expect(sameSpans(current, [{ ...base, tags: ["y"] }])).toBe(false);
  });

  it("keeps the current reference for identical data", () => {
    const current = [base];
    expect(keepSpans(current, [{ ...base, tags: ["x"] }])).toBe(current);
  });
});

it("shows write verification for timeouts recorded only by flag", () => {
  const step = { toolName: "refund", timedOut: true };
  const html = renderToStaticMarkup(createElement(FixBox, { step, recovered: false }));
  expect(html).toContain("original request status");
});

it("finishes demo status without a score query but waits for a real project", () => {
  function Row({ enabled }: { enabled: boolean }) {
    const feedback = useFeedback(enabled ? "project" : "demo", ["run"], enabled);
    return createElement(StatusCell, { row: { errorCount: 0 }, checksLoaded: feedback.checksLoaded });
  }
  expect(renderToStaticMarkup(createElement(Row, { enabled: false }))).toContain(">done<");
  expect(renderToStaticMarkup(createElement(Row, { enabled: true }))).toContain("Loading check results");
});
