import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { getFunctionName } from "convex/server";
const useQuery = vi.hoisted(() => vi.fn());
vi.mock("convex/react", () => ({ useMutation: () => async () => {}, useQuery }));
import { AddToTestSetButton, runInputForTestSet } from "./add-to-test-set-button";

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
