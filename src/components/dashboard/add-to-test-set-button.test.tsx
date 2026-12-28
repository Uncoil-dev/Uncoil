import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { getFunctionName } from "convex/server";
const useQuery = vi.hoisted(() => vi.fn());
vi.mock("convex/react", () => ({ useMutation: () => async () => {}, useQuery }));
import { AddToTestSetButton, runInputForTestSet, suggestedRequest } from "./add-to-test-set-button";

const render = (input: string) => renderToStaticMarkup(createElement(AddToTestSetButton, { projectId: "p1", runId: "run_1", input, className: "b" }));

describe("runInputForTestSet", () => {
  it("prefers the root step's input over a child's", () => {
    expect(runInputForTestSet([{ parentSpanId: "a", input: "child" }, { parentSpanId: "", input: " root " }])).toBe("root");
  });
  it("falls back to the first step with an input, and to empty", () => {
    expect(runInputForTestSet([{ parentSpanId: "a", input: "child" }])).toBe("child");
    expect(runInputForTestSet(null)).toBe("");
  });
});

describe("AddToTestSetButton", () => {
  it("shows nothing until the sets load", () => {
    useQuery.mockReturnValue(undefined);
    expect(render("hi")).toBe("");
  });
  it("is one button when there are no sets or one set, and cannot be pressed without an input", () => {
    useQuery.mockImplementation((ref) => (getFunctionName(ref) === "projects:myAccess" ? { canChange: true, canAdmin: false, canPay: false } : []));
    expect(render("hi")).toContain("Add to test set");
    expect(render("hi")).not.toContain('disabled=""');
    expect(render("")).toContain('disabled=""');
  });
});

describe("runInputForTestSet length", () => {
  it("caps a very long input at the row limit", () => {
    expect(runInputForTestSet([{ parentSpanId: "", input: "a".repeat(30_000) }])).toHaveLength(20_000);
  });
});

it("never saves a tool argument as the request of a run with an empty root", () => {
  const tool = { spanType: "tool", parentSpanId: "root", input: '{"country":"NO"}' };
  const root = { spanType: "error", parentSpanId: "", input: "" };
  expect(runInputForTestSet([tool, root])).toBe("");
  expect(runInputForTestSet([tool, { ...root, input: "Oslo, Norway" }])).toBe("Oslo, Norway");
});

describe("suggestedRequest", () => {
  const step = (over: object) => ({ spanId: "s", spanType: "llm", input: "", output: "", modelId: "", toolName: "", parentSpanId: "root", errorType: "", errorMessage: "", createdAt: "2026-01-01 00:00:02.000", ...over });
  const root = step({ spanId: "root", spanType: "error", toolName: "refund", parentSpanId: "", createdAt: "2026-01-01 00:00:01.000" });
  const tool = step({ spanId: "t", spanType: "tool", toolName: "find_order", input: '{"orderId":"ord_1"}', createdAt: "2026-01-01 00:00:01.500" });
  const model = step({ spanId: "m", modelId: "claude-sonnet-5-6", input: JSON.stringify([{ role: "system", content: "Be kind" }, { role: "user", content: "Refund ord_1" }]) });

  it("offers the message the model got when a crashed run kept no request", () => {
    expect(suggestedRequest([model, tool, root])).toBe("Refund ord_1");
  });
  it("offers nothing when the request was recorded or only a tool argument is there", () => {
    expect(suggestedRequest([{ ...root, input: "Refund ord_2" }, model])).toBe("");
    expect(suggestedRequest([root, tool])).toBe("");
    expect(suggestedRequest(null)).toBe("");
  });
  it("makes the button usable without a recorded request", () => {
    useQuery.mockImplementation((ref) => (getFunctionName(ref) === "projects:myAccess" ? { canChange: true, canAdmin: false, canPay: false } : []));
    const html = renderToStaticMarkup(createElement(AddToTestSetButton, { projectId: "p1", runId: "run_1", input: "", suggestion: "Refund ord_1", className: "b" }));
    expect(html).not.toContain('disabled=""');
    expect(html).toContain('aria-haspopup="dialog"');
  });
});
