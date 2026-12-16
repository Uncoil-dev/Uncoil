import { describe, expect, it } from "vitest";
import { summarizeFailure } from "./run-failure";

const span = (spanId: string, spanType: string, extra: Record<string, string> = {}) =>
  ({ spanId, parentSpanId: "", spanType, toolName: "", modelId: "", errorType: "", errorMessage: "", ...extra });

describe("summarizeFailure", () => {
  it("returns null when no step failed", () => {
    expect(summarizeFailure([span("a", "llm", { modelId: "gpt-4o" })])).toBeNull();
  });

  it("names the first failing step, its position and the steps above it", () => {
    const spans = [
      span("root", "agent", { toolName: "support-agent" }),
      span("plan", "llm", { parentSpanId: "root", modelId: "gpt-4o" }),
      span("lookup", "tool", { parentSpanId: "root", toolName: "search_orders", errorType: "TimeoutError", errorMessage: "timed out" }),
      span("later", "tool", { parentSpanId: "root", toolName: "send_email", errorType: "Error", errorMessage: "second" }),
    ];
    expect(summarizeFailure(spans)).toEqual({
      stepId: "lookup", stepName: "search_orders", stepType: "tool", stepIndex: 2,
      errorType: "TimeoutError", errorMessage: "timed out", parentChain: ["support-agent"],
    });
  });

  it("trims and redacts the message and survives a parent cycle", () => {
    const spans = [
      span("a", "tool", { parentSpanId: "b", toolName: "a" }),
      span("b", "error", { parentSpanId: "a", toolName: "b", errorMessage: `key sk-abcdefghijklmnopqrstuvwxyz123456 ${"x".repeat(600)}` }),
    ];
    const failure = summarizeFailure(spans)!;
    expect(failure.errorMessage).not.toContain("sk-abcdefghijklmnopqrstuvwxyz123456");
    expect(failure.errorMessage!.length).toBeLessThanOrEqual(500);
    expect(failure.parentChain).toEqual(["a"]);
  });
});

it("reports the originating tool in the API when its parent also failed", () => {
  const rows = [
    span("parent", "error", { toolName: "agent" }),
    span("child", "tool", { parentSpanId: "parent", errorType: "TimeoutError" }),
  ];
  expect(summarizeFailure(rows)).toMatchObject({ stepId: "child", parentChain: ["agent"] });
});
