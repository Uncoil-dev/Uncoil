import { describe, expect, it } from "vitest";
import { toRunSummary } from "./run-summary";

const base = { runId: "run_1", traceName: "agent", startedAt: "2026-01-01T00:00:00.000Z", durationMs: "900", spanCount: "3", errorCount: "0", totalCostUsd: "0.5", inputTokens: "10", outputTokens: "5" };

describe("toRunSummary", () => {
  it("coerces numeric strings and marks error-free runs as succeeded", () => {
    expect(toRunSummary(base)).toEqual({ runId: "run_1", name: "agent", status: "succeeded", outcome: "succeeded", startedAt: base.startedAt, durationMs: 900, spanCount: 3, totalCostUsd: 0.5, totalTokens: 15, firstError: null });
  });

  it("marks runs with errors as failed and redacts the first error", () => {
    const summary = toRunSummary({ ...base, errorCount: 2, firstErrorMessage: "bad key sk-abcdefghijklmnopqrstuvwxyz123456" });
    expect(summary.status).toBe("failed");
    expect(summary.firstError).not.toContain("sk-abcdefghijklmnopqrstuvwxyz123456");
  });

  it("applies the project's own redaction rules", () => {
    const summary = toRunSummary({ ...base, errorCount: 1, firstErrorMessage: "mail jo@example.com or 123-45-6789" }, ["email"]);
    expect(summary.firstError).not.toContain("jo@example.com");
    expect(summary.firstError).toContain("123-45-6789");
  });

  it("says how the run ended in outcome and leaves the published status as it was", () => {
    const of = (row: Partial<Parameters<typeof toRunSummary>[0]>) => { const { status, outcome } = toRunSummary({ ...base, ...row }); return `${status} ${outcome}`; };
    expect(of({ errorCount: "1", recovered: 0, running: 0 })).toBe("failed failed");
    expect(of({ errorCount: "1", recovered: 1, running: 0 })).toBe("failed recovered");
    expect(of({ errorCount: "1", recovered: 0, running: 1 })).toBe("failed running");
    expect(of({ running: 1 })).toBe("succeeded running");
  });
});
