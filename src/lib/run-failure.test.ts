import { describe, expect, it } from "vitest";
import { summarizeFailure } from "./run-failure";

const span = (spanId: string, spanType: string, extra: Record<string, string> = {}) =>
  ({ spanId, parentSpanId: "", spanType, toolName: "", modelId: "", errorType: "", errorMessage: "", createdAt: "2026-12-24 01:00:00.000", ...extra });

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

  it("names the error that ended the run, not one a retry got past", () => {
    const at = (second: number) => ({ createdAt: `2026-12-24 01:00:0${second}.000` });
    const refused = { errorType: "ApiError", errorMessage: "409 invoice total does not match" };
    const busy = span("busy", "tool", { parentSpanId: "root", toolName: "fetch_usage", input: '{"cursor":"p4"}', errorType: "ApiError", errorMessage: "429 slow down", ...at(1) });
    const again = span("again", "tool", { parentSpanId: "root", toolName: "fetch_usage", input: "{}", ...at(2) });
    const post = span("post", "tool", { parentSpanId: "root", toolName: "post_invoice", ...refused, ...at(3) });
    expect(summarizeFailure([span("root", "error", { toolName: "billing-agent", ...refused, ...at(0) }), busy, again, post]))
      .toMatchObject({ stepId: "post", stepIndex: 3, errorMessage: refused.errorMessage });
    // The same steps sent without parents, with the retried call after the refused one.
    const flat = (spans: ReturnType<typeof span>[]) => spans.map((step) => ({ ...step, parentSpanId: "" }));
    const notify = { toolName: "notify", input: '{"to":"ops"}' };
    const late = span("late", "tool", { ...notify, errorType: "ApiError", errorMessage: "429 slow down", ...at(4) });
    expect(summarizeFailure(flat([post, late, span("sent", "tool", { ...notify, ...at(5) }), span("end", "run_end", at(6))])))
      .toMatchObject({ stepId: "post" });
    // The run got past its only error, so that one is all there is to name.
    expect(summarizeFailure([span("root", "run_end", at(0)), busy, again])).toMatchObject({ stepId: "busy" });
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
