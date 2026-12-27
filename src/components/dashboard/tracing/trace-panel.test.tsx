// @vitest-environment node
// next/image expects a browser document under the default edge-runtime environment; server rendering here runs in plain Node.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { getFunctionName } from "convex/server";
import { afterEach, describe, expect, it, vi } from "vitest";
const useQuery = vi.hoisted(() => vi.fn<(...args: unknown[]) => unknown>(() => undefined));
vi.mock("convex/react", async (orig) => ({ ...(await orig<object>()), useMutation: () => async () => {}, useQuery }));
const own = { on: false, canChange: true, ownCompany: "Mistral" };
/** A project with its own AI key, so the places that need an AI are shown. */
const withOwnAi = () => useQuery.mockImplementation((...[fn]: unknown[]) => (getFunctionName(fn as never) === "aiChecks:hostedAi" ? own : undefined));
import { clearPrefetchedSpans, rememberSpans } from "./span-prefetch";
import { useFeedback } from "./feedback";
import { FixBox } from "./fix-box";
import { StatusCell } from "./status-cell";
import { questionStepId } from "./format";
import { copyWithFlag, graphFixResolver, keepSpans, sameSpans, stepFixPrompt, TracePanel, traceStatusLabel, visibleStepId } from "./trace-panel";
import { cardFixStep } from "./trace-views";

const panel = (extra: { projectId?: string; hasPrev?: boolean; hasNext?: boolean }) => renderToStaticMarkup(createElement(TracePanel, {
  projectId: "p1", runId: "run_1", summary: undefined, view: "tree", onView: () => {}, onClose: () => {}, onFilter: () => {}, onStep: () => {}, ...extra,
}));

describe("traceStatusLabel", () => {
  const base = { traceName: "t", durationMs: 1, totalCostUsd: 0, inputTokens: 0, outputTokens: 0, endUserId: "", sessionId: "", tags: [], errorCount: 0 };
  it("names the status, falling back to the error count and ok flag", () => {
    expect(traceStatusLabel(undefined)).toBeNull();
    expect(traceStatusLabel({ ...base, status: "completed" })).toBe("completed");
    expect(traceStatusLabel({ ...base, status: "timed_out" })).toBe("timed out");
    expect(traceStatusLabel({ ...base, errorCount: 2 })).toBe("2 errors");
    expect(traceStatusLabel({ ...base, errorCount: 1, recovered: 1 })).toBe("1 failed step");
    expect(traceStatusLabel({ ...base, errorCount: 2, running: 1 })).toBe("running · 2 failed steps");
    expect(traceStatusLabel({ ...base, ok: false })).toBe("1 error");
    expect(traceStatusLabel({ ...base, ok: true })).toBe("completed");
    expect(traceStatusLabel(base)).toBe("completed");
  });
});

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

  it("uses a tighter header on phones so the steps and detail get the screen", () => {
    const header = panel({}).match(/<aside [^>]*>\s*<div class="([^"]*)"/)![1];
    expect(header).toContain("max-sm:px-2");
    expect(header).toContain("max-sm:gap-1");
  });

  it("gives every header button a 40px tap target on phones", () => {
    const header = panel({}).match(/<aside [^>]*>\s*<div class="[^"]*">([\s\S]*?)<\/div>\s*<div class="flex (?:shrink-0 flex-wrap|min-h-0 flex-1 flex-col)/)![1];
    const buttons = header.match(/<button [^>]*>/g)!.filter((button) => button.includes("h-7"));
    expect(buttons.length).toBeGreaterThan(5);
    for (const button of buttons) expect(button).toMatch(/max-sm:h-10/);
    for (const label of ["Previous trace", "Next trace"]) {
      expect(buttons.find((button) => button.includes(`aria-label="${label}"`))).toContain("max-sm:w-10");
    }
    expect(buttons.find((button) => button.includes('aria-label="Close trace"'))).toContain("max-sm:min-w-10");
  });

  it("labels the phone close button, keeps the full name in the title and folds secondary actions into an Actions disclosure", () => {
    withOwnAi();
    const summary = { traceName: "support-agent: refund flow for a very long customer request", durationMs: 1, totalCostUsd: 0, inputTokens: 0, outputTokens: 0, endUserId: "", sessionId: "", tags: [], errorCount: 0, status: "completed" };
    const html = renderToStaticMarkup(createElement(TracePanel, { projectId: "p1", runId: "run_hdr", summary, view: "tree", onView: () => {}, onClose: () => {}, onFilter: () => {}, onStep: () => {} }));
    expect(html).toContain("Back to traces");
    expect(html).toMatch(/<h2 [^>]*title="support-agent: refund flow for a very long customer request"/);
    expect(html).toMatch(/<h2 [^>]*max-sm:line-clamp-3/);
    expect(html).toMatch(/<button [^>]*aria-expanded="false"[^>]*>Actions<\/button>/);
    for (const label of ["Download trace as JSON", "Download trace as JSON Lines", "Copy trace as JSON", "Star trace"]) {
      expect(html.match(new RegExp(`<button [^>]*aria-label="${label}"[^>]*>`))![0]).toContain("max-sm:hidden");
    }
    expect(html.match(/<button [^>]*>Ask AI<\/button>/)![0]).not.toContain("max-sm:hidden");
    expect(html).toContain("completed");
  });

  it("gives the run id copy button, step rows and payload copy buttons names and phone tap targets", () => {
    rememberSpans("p1", "run_tap", [
      { spanId: "a", parentSpanId: "", spanType: "tool", createdAt: "2026-01-01T00:00:00Z", latencyMs: 1500, costUsd: 0, toolName: "lookup", input: '{"q":1}', output: '{"ok":true}', metadata: '{"k":1}' },
      { spanId: "b", parentSpanId: "", spanType: "tool", createdAt: "2026-01-01T00:00:01Z", latencyMs: 20, costUsd: 0, toolName: "charge", errorType: "Boom", errorMessage: "no" },
    ]);
    try {
      const html = renderToStaticMarkup(createElement(TracePanel, {
        projectId: "p1", runId: "run_tap", summary: undefined, view: "tree", onView: () => {}, onClose: () => {}, onFilter: () => {}, onStep: () => {}, initialStepId: "a",
      }));
      const buttons = html.match(/<button [^>]*>/g)!;
      // Step rows carry a name that does not depend on visible text, so rows skipped by content-visibility still have one.
      expect(html).toMatch(/<button [^>]*aria-label="lookup, tool, [^"]+"/);
      expect(html).toMatch(/<button [^>]*aria-label="charge, tool, failed, [^"]+"/);
      const runId = buttons.find((button) => !button.includes("aria-label") && button.includes("text-[#8B93A1] hover:text-white max-sm:inline-flex"));
      expect(runId).toContain("max-sm:min-h-10");
      for (const label of ["Copy input", "Copy output"]) {
        expect(buttons.find((button) => button.includes(`aria-label="${label}"`))).toContain("max-sm:min-h-10");
      }
    } finally {
      clearPrefetchedSpans();
    }
  });

  it("keeps retry, error type, cost and tokens in a step row's accessible name, and shows a marker on the What if summary", () => {
    rememberSpans("p1", "run_name", [
      { spanId: "a", parentSpanId: "", spanType: "tool", createdAt: "2026-01-01T00:00:00Z", latencyMs: 20, costUsd: 0, toolName: "charge", input: '{"q":1}', errorType: "Boom", errorMessage: "no" },
      { spanId: "b", parentSpanId: "", spanType: "tool", createdAt: "2026-01-01T00:00:01Z", latencyMs: 30, costUsd: 0, toolName: "charge", input: '{"q":1}', output: '{"ok":true}' },
      { spanId: "c", parentSpanId: "", spanType: "llm", createdAt: "2026-01-01T00:00:02Z", latencyMs: 100, costUsd: 1, modelId: "gpt-4o", inputTokens: 1000, outputTokens: 1000 },
    ]);
    try {
      const html = renderToStaticMarkup(createElement(TracePanel, { projectId: "p1", runId: "run_name", summary: undefined, view: "tree", onView: () => {}, onClose: () => {}, onFilter: () => {}, onStep: () => {} }));
      expect(html).toMatch(/aria-label="charge, tool, failed, [^"]*Boom"/);
      expect(html).toMatch(/aria-label="charge, tool, [^"]*Retry of step \d+/);
      expect(html).toMatch(/aria-label="[^"]*gpt-4o[^"]*, llm, [^"]*\$[^"]*2k? tok|aria-label="[^"]*llm, [^"]*tok"/);
      expect(html).toMatch(/<summary [^>]*>What if: cheaper model<span data-testid="summary-marker"/);
    } finally {
      clearPrefetchedSpans();
    }
  });

  it("does not call a run failed when a retry finished it but no input was recorded", () => {
    const steps = (closing: string) => [
      { spanId: "root", parentSpanId: "", spanType: closing, createdAt: "2026-01-01 00:00:00.000", latencyMs: 600, costUsd: 0, toolName: "generate" },
      { spanId: "a", parentSpanId: "root", spanType: "llm", createdAt: "2026-01-01 00:00:00.000", latencyMs: 300, costUsd: 0.02, toolName: "model call", errorType: "ModelError", metadata: '{"contentRecorded":false}' },
      { spanId: "b", parentSpanId: "root", spanType: "llm", createdAt: "2026-01-01 00:00:00.300", latencyMs: 300, costUsd: 0.03, toolName: "model call", metadata: '{"contentRecorded":false}' },
    ];
    const label = (runId: string, closing: string) => {
      rememberSpans("p1", runId, steps(closing));
      const html = renderToStaticMarkup(createElement(TracePanel, { projectId: "p1", runId, summary: undefined, view: "tree", onView: () => {}, onClose: () => {}, onFilter: () => {}, onStep: () => {} }));
      return html.match(/<div role="status"[^>]*><span [^>]*>([^<]*)</)?.[1];
    };
    try {
      expect(label("run_recovered", "run_end")).toBe("1 failed step");
      expect(label("run_failed", "error")).toMatch(/^Failed/);
    } finally {
      clearPrefetchedSpans();
    }
  });

  it("shows a call's words under its steps, and on one line in a run long enough to draw only the rows in view", () => {
    const html = (count: number) => {
      rememberSpans("p1", `run_call_${count}`, Array.from({ length: count }, (_, i) => ({ spanId: `s${i}`, parentSpanId: "", spanType: "internal", createdAt: "2026-01-01T00:00:00Z", latencyMs: 20, costUsd: 0, traceName: "agent reply", input: "Tuesday at ten?", output: "You're booked." })));
      return renderToStaticMarkup(createElement(TracePanel, { projectId: "p1", runId: `run_call_${count}`, summary: undefined, view: "tree", onView: () => {}, onClose: () => {}, onFilter: () => {}, onStep: () => {} }));
    };
    try {
      expect(html(2)).toMatch(/line-clamp-3[^>]*><span[^>]*>Caller: <\/span>Tuesday at ten\?/);
      const long = html(200);
      expect(long).not.toMatch(/line-clamp-3[^>]*><span[^>]*>Caller: /);
      expect(long).toMatch(/truncate[^>]*>Caller: Tuesday at ten\? · Agent: You&#x27;re booked\.</);
    } finally {
      clearPrefetchedSpans();
    }
  });

  it("keeps the What if dropdown inside the viewport on phones", () => {
    rememberSpans("p1", "run_whatif", [{
      spanId: "s1", parentSpanId: "", spanType: "llm", createdAt: "2026-01-01T00:00:00Z", latencyMs: 100,
      costUsd: 1, modelId: "gpt-4o", inputTokens: 1000, outputTokens: 1000,
    }]);
    try {
      const html = renderToStaticMarkup(createElement(TracePanel, {
        projectId: "p1", runId: "run_whatif", summary: undefined, view: "tree", onView: () => {}, onClose: () => {}, onFilter: () => {}, onStep: () => {},
      }));
      const dropdown = html.match(/<div class="([^"]*)"><p class="mb-1 text-\[#8B93A1\]">Same tokens/)![1];
      expect(dropdown).toContain("w-72");
      expect(dropdown).toContain("max-w-[calc(100vw-2rem)]");
    } finally {
      clearPrefetchedSpans();
    }
  });

  it("shows the failed check of a completed, recovered run and keeps it beside a failed step", () => {
    const base = { parentSpanId: "", spanType: "tool", latencyMs: 1, costUsd: 0, toolName: "refund", input: '{"id":1}', output: '{"ok":true}' };
    const summary = { traceName: "support", durationMs: 1, totalCostUsd: 0, inputTokens: 0, outputTokens: 0, endUserId: "", sessionId: "", tags: [], errorCount: 0, recovered: true };
    // Server rendering has no live query results, so only the run and check queries answer; the share-link query stays undefined.
    useQuery.mockImplementation(((query: Parameters<typeof getFunctionName>[0], args: unknown) => {
      if (args && typeof args === "object" && "traceIds" in args) return { ratings: {}, failedChecks: { run_chk: "refund amount" }, passedChecks: {} };
      return getFunctionName(query) === "agentRuns:getByRunIdForViewer" ? { status: "completed", errorCount: 0 } : undefined;
    }) as never);
    const render = () => renderToStaticMarkup(createElement(TracePanel, { projectId: "p1", runId: "run_chk", summary, view: "tree", onView: () => {}, onClose: () => {}, onFilter: () => {}, onStep: () => {} }));
    try {
      rememberSpans("p1", "run_chk", [{ ...base, spanId: "s1", createdAt: "2026-01-01T00:00:00Z" }]);
      const html = render();
      expect(html).toContain("Check failed");
      expect(html).toContain("refund amount");
      expect(html).toContain("recovered");
      expect(html).not.toContain("Run failed without a step error");
      clearPrefetchedSpans();
      rememberSpans("p1", "run_chk", [{ ...base, spanId: "s1", createdAt: "2026-01-01T00:00:00Z", errorType: "HTTPError", errorMessage: "boom" }]);
      const withStep = render();
      expect(withStep).toContain("Check failed");
      expect(withStep).toContain("refund amount");
    } finally {
      useQuery.mockImplementation(() => undefined);
      clearPrefetchedSpans();
    }
  });

  it("points from an empty first step to the model call that holds the question", () => {
    const step = { parentSpanId: "", latencyMs: 1, costUsd: 0, output: "Tomorrow" };
    const root = { ...step, spanId: "root", spanType: "run_start", toolName: "my-agent", createdAt: "2026-01-01T00:00:00Z" };
    const model = { ...step, spanId: "m1", parentSpanId: "root", spanType: "llm", modelId: "gpt-4o", input: '[{"role":"user","content":"Where is A1?"}]', createdAt: "2026-01-01T00:00:01Z" };
    const render = (spans: unknown[]) => {
      rememberSpans("p1", "run_q", spans as never);
      try { return renderToStaticMarkup(createElement(TracePanel, { projectId: "p1", runId: "run_q", summary: undefined, view: "tree", onView: () => {}, onClose: () => {}, onFilter: () => {}, onStep: () => {} })); }
      finally { clearPrefetchedSpans(); }
    };
    expect(render([root, model])).toContain("Open that step");
    // A side call that writes the chat title holds a question of its own, not the person's.
    const title = { ...model, spanId: "t1", input: "Generate a short title for this chat", createdAt: "2026-01-01T00:00:00.500Z" };
    expect(questionStepId(root, [root, title, model])).toBe("m1");
    expect(questionStepId(root, [root, title])).toBeNull();
    expect(render([{ ...root, input: "Where is A1?" }, model])).not.toContain("Open that step");
    expect(render([root, { ...model, input: "" }])).not.toContain("Open that step");
    expect(render([root, { ...model, input: "", metadata: '{"contentRecorded":false}' }])).not.toContain("Open that step");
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

  it("labels a demo trace as made up, since a link can open it without the rest of the demo in view", () => {
    expect(panel({ projectId: "demo" })).toContain("Made-up demo data");
    expect(panel({})).not.toContain("Made-up demo data");
  });

  it("names the JSON Lines download button", () => {
    expect(panel({})).toContain('aria-label="Download trace as JSON Lines"');
  });

  it("offers Ask AI only when an AI can answer", () => {
    expect(panel({})).not.toContain(">Ask AI</button>");
    withOwnAi();
    try { expect(panel({})).toContain(">Ask AI</button>"); } finally { useQuery.mockImplementation(() => undefined); }
  });

  it("opens a demo trace without asking the database about share links", () => {
    // The demo project id is not a database id, so the share-link query rejects it and the page errors.
    useQuery.mockImplementation((...[, args]: unknown[]) => { if (args !== "skip") throw new Error("ArgumentValidationError: Value does not match validator"); });
    try {
      const html = panel({ projectId: "demo" });
      expect(html).toContain('aria-label="Download trace as JSON"');
      expect(html).not.toContain(">Share<");
      expect(html).toContain(">Ask AI</button>");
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

describe("TracePanel run investigation", () => {
  const step = { spanId: "s1", parentSpanId: "", spanType: "llm", createdAt: "2026-01-01T00:00:00Z", latencyMs: 5, costUsd: 0, output: "Done." };
  const open = (projectId: string, spans: object[], errorCount: number, status?: string) => {
    rememberSpans(projectId, "run_silent", spans);
    try {
      return renderToStaticMarkup(createElement(TracePanel, {
        projectId, runId: "run_silent", summary: { traceName: "support", errorCount, status } as never, view: "tree", onView: () => {}, onClose: () => {}, onFilter: () => {}, onStep: () => {},
      }));
    } finally {
      clearPrefetchedSpans();
    }
  };

  it("offers a run investigation for a run stored as failed whose steps recorded no error", () => {
    useQuery.mockImplementation(((query: Parameters<typeof getFunctionName>[0], args: unknown) => {
      if (args && typeof args === "object" && "traceIds" in args) return { ratings: {}, failedChecks: {}, passedChecks: {} };
      return getFunctionName(query) === "agentRuns:getByRunIdForViewer" ? { status: "failed", errorCount: 1 } : undefined;
    }) as never);
    try {
      const html = open("p1", [step], 1);
      expect(html).toContain('aria-label="Run investigation"');
      expect(html).toContain("Copy investigation prompt");
    } finally {
      useQuery.mockImplementation(() => undefined);
    }
    const demo = open("demo", [step], 1, "failed");
    expect(demo).toContain('aria-label="Run investigation"');
  });

  it("does not call a run failed from its error count while the stored status is unknown", () => {
    expect(open("p1", [step], 3)).not.toContain("Run investigation");
    expect(open("demo", [step], 3)).not.toContain("Run investigation");
  });

  it("leaves it out when a step failed or the run did not fail", () => {
    expect(open("p1", [{ ...step, errorType: "HTTPError" }], 1)).not.toContain("Run investigation");
    expect(open("p1", [step], 0)).not.toContain("Run investigation");
  });
});

describe("TracePanel repeat chip", () => {
  const call = (id: string, n: number, extra: Record<string, unknown>) => ({
    spanId: id, parentSpanId: "", spanType: "tool", createdAt: `2026-01-01T00:00:0${n}Z`, latencyMs: 5, costUsd: 0,
    toolName: "lookup_order", input: '{"id":7}', output: '{"total":12}', ...extra,
  });
  const chip = (spans: object[]) => {
    rememberSpans("p1", "run_loop", spans);
    try {
      return renderToStaticMarkup(createElement(TracePanel, { projectId: "p1", runId: "run_loop", summary: undefined, view: "tree", onView: () => {}, onClose: () => {}, onFilter: () => {}, onStep: () => {} }));
    } finally {
      clearPrefetchedSpans();
    }
  };

  it("shows Looped for identical calls with known equal payloads", () => {
    expect(chip([call("a", 1, {}), call("b", 2, {}), call("c", 3, {})])).toContain("Looped x3");
  });

  it("omits it when the panel would call the repeats polling", () => {
    const poll = { toolName: "check_job_status", input: '{"job":"j1"}', output: '{"status":"pending"}' };
    expect(chip([call("a", 1, poll), call("b", 2, poll), call("c", 3, poll)])).not.toContain("Looped");
  });

  it("omits it when outputs are empty, masked or errored", () => {
    for (const extra of [{ output: "" }, { output: "[REDACTED]" }, { errorType: "HTTPError", output: "boom" }]) {
      expect(chip([call("a", 1, extra), call("b", 2, extra), call("c", 3, extra)])).not.toContain("Looped");
    }
  });
});

describe("TracePanel failure banner", () => {
  const at = (n: number) => ({ createdAt: `2026-01-01 00:00:0${n}.000`, latencyMs: 5, costUsd: 0 });
  const root = { ...at(0), spanId: "root", parentSpanId: "", spanType: "agent", traceName: "refund-agent", input: '{"order":1}', output: "" };
  const lookup = { ...at(1), spanId: "lookup", parentSpanId: "root", spanType: "tool", toolName: "lookup_customer", input: '{"id":9}', errorType: "NotFound", errorMessage: "customer cus_9 not found" };
  const refund = { ...at(2), spanId: "refund", parentSpanId: "root", spanType: "tool", toolName: "issue_refund", input: '{"id":1}', errorType: "ApiError", errorMessage: "order_id is required" };
  const open = (spans: object[]) => {
    rememberSpans("p1", "run_end", spans);
    try {
      const html = renderToStaticMarkup(createElement(TracePanel, { projectId: "p1", runId: "run_end", summary: undefined, view: "tree", onView: () => {}, onClose: () => {}, onFilter: () => {}, onStep: () => {} }));
      const banner = html.match(/<div role="status" class="[^"]*bg-\[#1E1314\][^"]*">([\s\S]*?)<button/)?.[1].replace(/<[^>]+>/g, "|") ?? "";
      return { banner, detail: html.match(/<h3 [^>]*>([^<]*)<\/h3>/)?.[1] };
    } finally {
      clearPrefetchedSpans();
    }
  };

  it("names and opens the step that ended the run, not an earlier error the agent caught", () => {
    const { banner, detail } = open([{ ...root, errorType: "ApiError", errorMessage: "order_id is required" }, lookup, refund]);
    expect(banner).toContain("Failed · ended the run");
    expect(banner).toContain("issue_refund");
    expect(banner).not.toContain("lookup_customer");
    expect(detail).toBe("issue_refund");
  });

  it("names the agent when its own code crashed after a caught error", () => {
    const { banner, detail } = open([{ ...root, errorType: "KeyError", errorMessage: "'total'" }, lookup]);
    expect(banner).toContain("Failed · ended the run");
    expect(banner).toContain("KeyError");
    expect(detail).toBe("refund-agent");
  });

  it("does not claim a step ended a run whose agent finished or has not reported yet", () => {
    for (const spans of [[root, lookup, refund], [{ ...lookup, parentSpanId: "" }, { ...refund, parentSpanId: "" }, { ...root, ...at(3) }]]) expect(open(spans).banner).not.toContain("ended the run");
    expect(open([root, lookup, refund]).banner).toContain("Failed · first of 2");
    expect(open([lookup, refund]).banner).toContain("Failed · 1 of 2");
    expect(open([root, lookup]).banner).toMatch(/\|Failed\|/);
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
    expect(fix?.prompt.split("## Error\n")[1].split("\n\n")[0]).toBe("SMTPError: mailbox full");
  });

  it("keeps the first problem when the selected step is recovered or did not fail", () => {
    const retried = [...run, step("send_email_retry", 3, { toolName: "send_email" })];
    expect(stepFixPrompt(retried, "send_email", "search_docs")?.stepId).toBe("search_docs");
    expect(stepFixPrompt(run, "root", "search_docs")?.stepId).toBe("search_docs");
  });

  it("covers the agent's own crash after a caught error", () => {
    const crashed = [{ ...run[0], errorType: "KeyError", errorMessage: "'total'" }, run[1]];
    const fix = stepFixPrompt(crashed, "root", "root");
    expect(fix?.stepId).toBe("root");
    expect(fix?.prompt).toContain("KeyError: 'total'");
  });

  it("gives each failed graph card the prompt for its own step, built only when the button is used", () => {
    const built: string[] = [];
    const fix = graphFixResolver(run, (stepId, prompt) => { built.push(stepId); return `fix:${stepId}:${(prompt.split("## Error")[1] ?? "").split("##")[0].includes("mailbox full") ? "smtp" : (prompt.split("## Error")[1] ?? "").split("##")[0].includes("404 on docs") ? "http" : "?"}`; });
    expect(built).toEqual([]);
    expect(fix.textFor(cardFixStep(["send_email"], "search_docs", fix.stepIds)!)).toBe("fix:send_email:smtp");
    expect(fix.textFor(cardFixStep(["search_docs"], "send_email", fix.stepIds)!)).toBe("fix:search_docs:http");
    expect(cardFixStep(["root"], "send_email", fix.stepIds)).toBeUndefined();
    fix.textFor("send_email");
    expect(built).toEqual(["send_email", "search_docs"]);
  });

  it("leaves a recovered failure's card without a Fix button and prefers the selected call in a merged card", () => {
    const retried = [...run, step("send_email_retry", 3, { toolName: "send_email" })];
    const fix = graphFixResolver(retried, (stepId) => `fix:${stepId}`);
    expect([...fix.stepIds]).toEqual(["search_docs"]);
    expect(fix.textFor("send_email")).toBeUndefined();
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
  expect(renderToStaticMarkup(createElement(Row, { enabled: false }))).toContain(">completed<");
  expect(renderToStaticMarkup(createElement(Row, { enabled: true }))).toContain("Loading check results");
});

it("counts the failed steps of a run that finished, in amber so it reads as neither failed nor clean", () => {
  const html = renderToStaticMarkup(createElement(StatusCell, { row: { errorCount: 1, recovered: 1 } }));
  expect(html).toContain(">1 failed step<");
  expect(html).toContain("#F4D44D");
  expect(html).toContain("1 step failed along the way");
  expect(html).not.toContain("#FF8A8A");
  expect(renderToStaticMarkup(createElement(StatusCell, { row: { errorCount: 2 } }))).toContain("2 errors");
});
