import { describe, expect, it } from "vitest";
import { runLabelRow, type LabelSpan } from "./run-labels";

const at = (second: number) => new Date(Date.UTC(2026, 11, 9, 12, 0, second)).toISOString();
const step = (spanId: string, second: number, extra: Partial<LabelSpan> = {}): LabelSpan => ({ spanId, spanType: "tool_call", createdAt: at(second), ...extra });

describe("runLabelRow", () => {
  it("counts the cost of the steps after the failing one as wasted, and the time until it failed", () => {
    const spans = [
      step("a", 0, { spanType: "llm_call", modelId: "gpt-4o", costUsd: 0.01, latencyMs: 500, endUserId: "u1" }),
      step("b", 2, { toolName: "search_orders", errorType: "HTTPError", latencyMs: 1000 }),
      step("c", 4, { spanType: "llm_call", modelId: "gpt-4o", costUsd: 0.02 }),
      step("d", 6, { spanType: "llm_call", modelId: "gpt-4o", costUsd: 0.03 }),
    ];
    const row = runLabelRow("p1", "r1", spans, { status: "failed" });
    expect(row).toMatchObject({ status: "failed", failureType: "tool_error", evidenceSpanId: "b", endUserId: "u1", timeToFailMs: 3000, replied: 0 });
    expect(row.wastedAfterFailureUsd).toBeCloseTo(0.05);
    expect(row.costUsd).toBeCloseTo(0.06);
  });

  it("marks a negative follow-up from the user as frustrated, and a run with one message as not replied", () => {
    const spans = [
      step("a", 0, { spanType: "user", input: "Cancel order 12" }),
      step("b", 1, { spanType: "llm_call", modelId: "gpt-4o", output: "Done." }),
      step("c", 2, { spanType: "user", input: "That is wrong, it is still open" }),
      step("d", 3, { spanType: "llm_call", modelId: "gpt-4o", output: "Let me check." }),
    ];
    expect(runLabelRow("p1", "r1", spans, { status: "completed" })).toMatchObject({ frustrated: 1, replied: 1, failureType: "", status: "completed" });
    expect(runLabelRow("p1", "r1", spans.slice(0, 2), { status: "completed" })).toMatchObject({ frustrated: 0, replied: 0 });
  });

  it("reads ClickHouse times as UTC and stores a whole number of milliseconds", () => {
    const spans = [
      step("a", 0, { createdAt: "2026-12-09 12:00:00", spanType: "llm_call", modelId: "gpt-4o" }),
      step("b", 0, { createdAt: "2026-12-09 12:00:01", toolName: "search", errorType: "HTTPError", latencyMs: 250.6 }),
    ];
    expect(runLabelRow("p1", "r1", spans, { status: "failed" })).toMatchObject({ createdAt: "2026-12-09T12:00:00.000Z", timeToFailMs: 1251 });
  });

  it("labels a run that finished after an error as recovered", () => {
    const spans = [step("a", 0, { toolName: "search", errorType: "HTTPError" }), step("b", 1, { toolName: "search", output: "ok" })];
    expect(runLabelRow("p1", "r1", spans, { status: "completed" })).toMatchObject({ status: "recovered", failureType: "tool_error" });
  });
});
