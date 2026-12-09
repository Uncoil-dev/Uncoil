import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Transcript } from "./session-reader";
import type { Run } from "./use-group-detail";

const run = (n: number, over: Partial<Run> = {}): Run => ({ runId: `r${n}`, traceName: "chat", startedAt: `2026-12-09T10:0${n}:00Z`, durationMs: 2000, spanCount: 3, errorCount: 0, totalCostUsd: 0.01, modelId: "gpt-4o-mini", inputPreview: `question ${n}`, outputPreview: `answer ${n}`, ...over });

describe("Transcript", () => {
  it("shows each turn as a user bubble then an agent bubble with its cost and a running total", () => {
    const html = renderToStaticMarkup(<Transcript runs={[run(1), run(2)]} tracingBase="/t" />);
    expect(html.indexOf("question 1")).toBeLessThan(html.indexOf("answer 1"));
    expect(html.match(/data-bubble="user"/g)).toHaveLength(2);
    expect(html).toContain("$0.0100<");
    expect(html).toContain("$0.0200 so far");
  });

  it("marks a failed run without an answer inside the agent bubble", () => {
    const html = renderToStaticMarkup(<Transcript runs={[run(1, { errorCount: 1, outputPreview: "" })]} tracingBase="/t" />);
    expect(html).toContain("This run failed before it gave an answer.");
    expect(html).toContain("1 error");
  });
});
