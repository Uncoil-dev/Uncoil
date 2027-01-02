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
import { outputRepeatsError } from "./format";
import { copyWithFlag, keepSpans, sameSpans, stripFailure, TracePanel, traceStatusLabel, visibleStepId } from "./trace-panel";
import { sentenceText } from "@/lib/cause-from-steps";

const panel = (extra: { projectId?: string; hasPrev?: boolean; hasNext?: boolean }) => renderToStaticMarkup(createElement(TracePanel, {
  projectId: "p1", runId: "run_1", summary: undefined, view: "tree", onView: () => {}, onClose: () => {}, onFilter: () => {}, onStep: () => {}, ...extra,
}));

/** The words of the strip that says what broke. */
const strip = (html: string) => (html.match(/<section [^>]*aria-label="Fix this run"[^>]*>([\s\S]*?)<\/section>/)?.[1] ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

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

describe("a fast run recorded by the Python SDK", () => {
  const at = (ms: number) => new Date(Date.parse("2026-12-30T01:00:00.100Z") + ms).toISOString();
  const steps = [
    { spanId: "root", parentSpanId: "", spanType: "agent", createdAt: at(0), latencyMs: 43, costUsd: 0, traceName: "support-agent", input: '["Refund order 1003"]' },
    { spanId: "look", parentSpanId: "root", spanType: "tool", createdAt: at(20), latencyMs: 1, costUsd: 0, toolName: "look_up_order", input: '["1003"]' },
    { spanId: "chat", parentSpanId: "root", spanType: "llm", createdAt: at(30), latencyMs: 1, costUsd: 0, traceName: "chat" },
  ];
  const html = (summary?: object) => {
    rememberSpans("p1", "run_fast", steps as never);
    return renderToStaticMarkup(createElement(TracePanel, { projectId: "p1", runId: "run_fast", summary: summary as never, view: "tree", onView: () => {}, onClose: () => {}, onFilter: () => {}, onStep: () => {} }));
  };

  it("says how long no step ran, names no slowest step and shows the message without brackets", () => {
    const text = html();
    expect(text).toContain("41 ms outside steps");
    expect(text).not.toContain("Slowest:");
    expect(text).toMatch(/<pre[^>]*>\s*Refund order 1003\s*<\/pre>/);
  });

  it("does not measure a run that is still going", () => {
    expect(html({ traceName: "support-agent", durationMs: 43, totalCostUsd: 0, inputTokens: 0, outputTokens: 0, endUserId: "", sessionId: "", tags: [], errorCount: 0, running: 1 })).not.toContain("outside steps");
  });
});

describe("a check that is tried more than once", () => {
  const step = (spanId: string, parentSpanId: string, second: number, extra: object) => ({ spanId, parentSpanId, createdAt: `2026-12-31T04:00:0${second}.000Z`, latencyMs: 100, costUsd: 0, ...extra });
  const attempt = (n: number, costUsd: number, extra: object = {}) => [
    step(`check${n}`, "root", n, { spanType: "agent", toolName: "check_invoice" }),
    step(`ledger${n}`, `check${n}`, n, { spanType: "tool", toolName: "fetch_ledger" }),
    step(`call${n}`, `check${n}`, n, { spanType: "llm_call", modelId: "gpt-5-mini", inputTokens: 100, outputTokens: 10, costUsd, ...extra }),
  ];
  const root = step("root", "", 0, { spanType: "run_end", traceName: "invoices" });
  const rows = (...tries: object[][]) => {
    rememberSpans("p1", "run_tries", [root, ...tries.flat()] as never);
    const html = renderToStaticMarkup(createElement(TracePanel, { projectId: "p1", runId: "run_tries", summary: undefined, initialStepId: "check1", view: "tree", onView: () => {}, onClose: () => {}, onFilter: () => {}, onStep: () => {} }));
    return { names: [...html.matchAll(/aria-label="((?:check_invoice|invoices|fetch_ledger)[^"]*)"/g)].map((match) => match[1]), html };
  };

  it("shows on each try what the steps inside it cost, and on nothing else", () => {
    const { names, html } = rows(attempt(1, 0.01), attempt(2, 0.03));
    expect(names).toEqual(["invoices, run_end, 100 ms", "check_invoice, agent, 100 ms, $0.0100 inside · 25%", "fetch_ledger, tool, 100 ms", "check_invoice, agent, 100 ms, $0.0300 inside · 75%", "fetch_ledger, tool, 100 ms"]);
    expect(html.match(/\$0\.0100 inside · 25%/g)).toHaveLength(3); // its name for screen readers, its row and its details
  });

  it("marks the sum as incomplete when a call inside has no price", () => {
    const { names } = rows([...attempt(1, 0.01), { ...attempt(1, 0, { metadata: '{"costSource":"none"}' })[2], spanId: "unpriced" }]);
    expect(names[1]).toMatch(/\$0\.0100\+ inside$/);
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
    expect(buttons.length).toBeGreaterThanOrEqual(5);
    for (const button of buttons) expect(button).toMatch(/max-sm:h-10/);
    for (const label of ["Previous trace", "Next trace"]) {
      expect(buttons.find((button) => button.includes(`aria-label="${label}"`))).toContain("max-sm:w-10");
    }
    expect(buttons.find((button) => button.includes('aria-label="Close trace"'))).toContain("max-sm:min-w-10");
  });

  it("labels the phone close button, keeps the full name in the title and folds the other actions into More", () => {
    withOwnAi();
    const summary = { traceName: "support-agent: refund flow for a very long customer request", durationMs: 1, totalCostUsd: 0, inputTokens: 0, outputTokens: 0, endUserId: "", sessionId: "", tags: [], errorCount: 0, status: "completed" };
    const html = renderToStaticMarkup(createElement(TracePanel, { projectId: "p1", runId: "run_hdr", summary, view: "tree", onView: () => {}, onClose: () => {}, onFilter: () => {}, onStep: () => {} }));
    expect(html).toContain("Back to traces");
    expect(html).toMatch(/<h2 [^>]*title="support-agent: refund flow for a very long customer request"/);
    expect(html).toMatch(/<h2 [^>]*max-sm:line-clamp-3/);
    expect(html).toMatch(/<button [^>]*aria-expanded="false"[^>]*>More</);
    const menu = html.match(/<div id="run-actions"[^>]*class="[^"]* hidden">([\s\S]*?)<\/div>/)![1];
    for (const label of ["Find similar runs", "☆ Star", "Download JSON", "Download JSONL", "Copy JSON"]) expect(menu).toContain(`>${label}</button>`);
    expect(menu).not.toContain("Ask AI");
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
      return strip(html);
    };
    try {
      expect(label("run_recovered", "run_end")).toContain("failed, but the run went on after it");
      expect(label("run_failed", "error")).not.toContain("the run went on");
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

  it("says what the agent was asked, where that text comes from, and why it is missing", () => {
    const step = { parentSpanId: "", latencyMs: 1, costUsd: 0, output: "Tomorrow" };
    const root = { ...step, spanId: "root", spanType: "run_end", toolName: "my-agent", createdAt: "2026-01-01T00:00:00Z" };
    const model = { ...step, spanId: "m1", parentSpanId: "root", spanType: "llm", modelId: "gpt-4o", input: '[{"role":"user","content":"Where is A1?"}]', createdAt: "2026-01-01T00:00:01Z" };
    const failed = { ...step, spanId: "t1", parentSpanId: "root", spanType: "tool", toolName: "find", input: '{"id":1}', errorType: "Boom", createdAt: "2026-01-01T00:00:02Z" };
    const line = (spans: unknown[], summary?: object) => {
      rememberSpans("p1", "run_q", spans as never);
      try {
        const html = renderToStaticMarkup(createElement(TracePanel, { projectId: "p1", runId: "run_q", summary: summary as never, view: "tree", onView: () => {}, onClose: () => {}, onFilter: () => {}, onStep: () => {} }));
        return html.match(/aria-label="What the agent was asked"[^>]*>([\s\S]*?)<\/section>/)?.[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      } finally { clearPrefetchedSpans(); }
    };
    expect(line([root, model, failed])).toBe("Asked Where is A1? From the first model step");
    expect(line([{ ...root, input: '["Where is B2?"]' }, model])).toBe("Asked Where is B2? From the run&#x27;s own input");
    const off = { input: "", metadata: '{"contentRecorded":false}' };
    expect(line([{ ...root, ...off }, { ...model, ...off }])).toBe("Asked Not shown. This run was sent without its text.");
    expect(line([root, { ...model, input: "" }])).toBe("Asked Not recorded for this run.");
    // The question may still be on its way.
    expect(line([{ ...model, input: "" }], { traceName: "a", durationMs: 1, totalCostUsd: 0, inputTokens: 0, outputTokens: 0, endUserId: "", sessionId: "", tags: [], errorCount: 0, running: 1 })).toBeUndefined();
  });

  it("offers a star toggle that starts unpressed", () => {
    expect(panel({})).toMatch(/aria-pressed="false"[^>]*>☆ Star</);
  });

  it("offers Find similar runs on real projects but not the demo", () => {
    expect(panel({})).toContain("Find similar runs");
    expect(panel({ projectId: "demo" })).not.toContain("Find similar runs");
  });

  it("labels a demo trace as made up, since a link can open it without the rest of the demo in view", () => {
    expect(panel({ projectId: "demo" })).toContain("Made-up demo data");
    expect(panel({})).not.toContain("Made-up demo data");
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
      expect(html).toContain("Download JSON");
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
      return { banner: strip(html), html, detail: html.match(/<h3 class="min-w-0[^>]*>([^<]*)<\/h3>/)?.[1] };
    } finally {
      clearPrefetchedSpans();
    }
  };

  it("names and opens the step that ended the run, not an earlier error the agent caught", () => {
    const { banner, detail } = open([{ ...root, errorType: "ApiError", errorMessage: "order_id is required" }, lookup, refund]);
    expect(banner).toMatch(/^issue_refund failed and the run ended there “order_id is required” ?\..* 1 more step failed\./);
    expect(banner).not.toContain("lookup_customer");
    expect(detail).toBe("issue_refund");
  });

  it("names the agent when its own code crashed after a caught error", () => {
    const { banner, detail } = open([{ ...root, errorType: "KeyError", errorMessage: "'total'" }, lookup]);
    expect(banner).toMatch(/^refund-agent failed .* 1 more step failed\./);
    expect(detail).toBe("refund-agent");
  });

  it("does not claim a step ended a run whose agent finished or has not reported yet", () => {
    for (const spans of [[root, lookup, refund], [{ ...lookup, parentSpanId: "" }, { ...refund, parentSpanId: "" }, { ...root, ...at(3) }]]) expect(open(spans).banner).not.toContain("the run ended there");
    expect(open([{ ...root, errorType: "Declined", errorMessage: "card_2 was declined" }, { ...lookup, errorType: "Declined", errorMessage: "card_2 was declined" }]).banner).toMatch(/^lookup_customer failed and the run ended there/);
    // The agent did something else before it reported the error.
    expect(open([{ ...root, errorType: "Declined", errorMessage: "card_2 was declined" }, { ...lookup, errorType: "Declined", errorMessage: "card_2 was declined" }, { ...refund, errorType: "", errorMessage: "" }]).banner).toMatch(/^lookup_customer failed “card_2/);
  });

  it("has one place to fix a failed run, and keeps the numbers row for numbers", () => {
    const { html } = open([root, lookup, refund]);
    expect(html.match(/aria-label="Other ways to fix it"/g)).toHaveLength(1);
    expect(html).toContain("Not your code? Send it");
    expect(html).not.toMatch(/· jump<|What if|Score this run|No known/);
  });

  it("offers a rating only when no step failed", () => {
    expect(open([root]).html).toContain('aria-label="Good answer"');
    expect(open([root, lookup]).html).not.toContain('aria-label="Good answer"');
  });
});

describe("stripFailure", () => {
  const step = (spanId: string, at: number, over: Record<string, string> = {}) => ({
    spanId, spanType: "tool_call", input: "q", output: "", modelId: "", toolName: spanId, parentSpanId: "root",
    errorType: "", errorMessage: "", createdAt: `2026-01-01T00:00:0${at}.000Z`, ...over,
  });
  const run = (request = "Refund order 7", stackTrace = "") => [
    step("root", 0, { spanType: "agent", parentSpanId: "", toolName: "", input: request }),
    step("search_docs", 1, { errorType: "HTTPError", errorMessage: "404 on docs" }),
    step("issue_refund", 2, { errorType: "Declined", errorMessage: "card declined", stackTrace }),
  ];
  const about = (spans = run(), extra = {}, problem = {}) => stripFailure(spans, { spanId: "issue_refund", reason: "error", ...problem }, { others: 1, nameOf: (id) => id, textFor: (prompt) => prompt, ...extra })!;

  it("hands over the step it names, and counts the others", () => {
    const failure = about();
    expect(sentenceText(failure.title)).toContain("issue_refund");
    expect(failure.text!.split("## Error\n")[1].split("\n\n")[0]).toBe("Declined: card declined");
    expect(failure).toMatchObject({ others: 1, calm: false, request: "Refund order 7", changes: "issue_refund" });
  });

  it("names the file, else the repository the run is tagged with", () => {
    expect(about(run("x", "Error: no\n    at pay (/home/k/shop/pay.ts:3:1)")).file).toBe("pay.ts");
    expect(about(run(), { tags: ["github:acme/shop"] })).toMatchObject({ file: undefined, repository: "acme/shop" });
    expect(about(run(), { tags: ["github:acme/shop\"><script>"] }).repository).toBeUndefined();
  });

  it("repeats the request only when it is short, plain and not hidden", () => {
    for (const request of ["a".repeat(81), '{"order":7}', "Refund [REDACTED_EMAIL]"]) expect(about(run(request)).request, request).toBeUndefined();
    const chat = (...said: string[]) => JSON.stringify({ messages: said.map((content) => ({ role: "user", content })) });
    expect(about(run(chat("Refund order 7"))).request).toBe("Refund order 7");
    expect(about(run(chat("Refund order 7", "yes"))).request).toBeUndefined();
  });

  it("has no text to hand over for a step that did not report an error", () => {
    const quiet = about(run(), {}, { spanId: "root", reason: "empty-output" });
    expect(sentenceText(quiet.title)).toMatch(/ came back empty$/);
    expect(quiet.calm).toBe(true);
    expect(quiet.text).toBeUndefined();
  });
});

it("says which tool a model asked for that the agent does not have, and opens on that call without calling the run failed", () => {
  const step = (spanId: string, second: number, more: object) => ({ spanId, parentSpanId: "root", spanType: "llm_call", createdAt: `2027-01-02T05:00:0${second}.000Z`, latencyMs: 900, costUsd: 0, modelId: "gpt-5-mini", input: "[]", ...more });
  rememberSpans("p1", "run_unknown_tool", [
    step("root", 0, { parentSpanId: "", spanType: "run_end", modelId: "", toolName: "support-agent", output: "Order A1 shipped." }),
    step("asks", 1, { input: JSON.stringify({ tools: [{ type: "function", name: "lookup_order" }] }), output: JSON.stringify([{ type: "tool_use", id: "t1", name: "web_search", input: {} }]) }),
    step("ends", 2, { input: JSON.stringify([{ type: "tool_result", tool_use_id: "t1", content: "Unknown tool: web_search" }]), output: "Order A1 shipped." }),
  ] as never);
  const html = renderToStaticMarkup(createElement(TracePanel, { projectId: "p1", runId: "run_unknown_tool", summary: undefined, view: "tree", onView: () => {}, onClose: () => {}, onFilter: () => {}, onStep: () => {} }));
  expect(strip(html)).toContain("gpt-5-mini asked for web_search , a tool your agent doesn't have".replace("'", "&#x27;"));
  expect(strip(html)).toContain("It could use lookup_order . Add the tool, or tell the model which tools it has.");
  expect(html).toMatch(/id="step-asks"[\s\S]*?aria-current="true"[\s\S]*?id="step-ends"/);
  expect(html).not.toContain("1 error");
});

it("leaves out the output of a failed step only when it is empty or repeats the error", () => {
  const error = { errorType: "Error", errorMessage: "no stock" };
  for (const output of ["", "null", "no stock", '"Error: no stock"', '{"error":"no stock","ok":false}']) expect(outputRepeatsError({ ...error, output }), output).toBe(true);
  for (const output of ["2 left", '{"error":"no stock","left":2}', "[1]"]) expect(outputRepeatsError({ ...error, output }), output).toBe(false);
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
