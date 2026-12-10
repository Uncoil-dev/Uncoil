import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SessionStepStrip, stripKind } from "./session-step-strip";

describe("SessionStepStrip", () => {
  it("shows a failed step as failed whatever its kind", () => {
    expect(stripKind({ type: "tool", failed: true })).toBe("failed");
    expect(stripKind({ type: "llm", failed: false })).toBe("llm");
    expect(stripKind({ type: "retrieval", failed: false })).toBe("other");
  });

  it("draws one block per step and describes the mix for screen readers", () => {
    const html = renderToStaticMarkup(createElement(SessionStepStrip, { steps: [
      { type: "llm", failed: false }, { type: "tool", failed: false }, { type: "tool", failed: true },
    ] }));
    expect(html.match(/data-kind=/g)).toHaveLength(3);
    expect(html).toContain("Latest 3 steps: 1 LLM calls, 1 tool calls, 1 failed");
  });

  it("draws nothing for a session with no steps yet", () => {
    expect(renderToStaticMarkup(createElement(SessionStepStrip, { steps: [] }))).toBe("");
  });
});
