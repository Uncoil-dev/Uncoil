import { describe, expect, it } from "vitest";
import { spansToJsonl } from "./trace-jsonl";

const span = (spanId: string, createdAt: string, extra: Record<string, unknown> = {}) => ({ spanId, parentSpanId: "", spanType: "tool", createdAt, latencyMs: 5, costUsd: 0, ...extra });

describe("spansToJsonl", () => {
  it("writes one parseable JSON object per line in start order, with payload strings decoded", () => {
    const out = spansToJsonl("run_1", [
      span("b", "2026-10-14 10:00:02", { input: '{"q":"later"}' }),
      span("a", "2026-10-14 10:00:01", { output: "line one\nline \"two\" end" }),
    ]);
    const lines = out.trimEnd().split("\n");
    expect(lines).toHaveLength(2);
    const parsed = lines.map((line) => JSON.parse(line));
    expect(parsed.map((row) => row.spanId)).toEqual(["a", "b"]);
    expect(parsed[0]).toMatchObject({ runId: "run_1", output: 'line one\nline "two" end' });
    expect(parsed[1].input).toEqual({ q: "later" });
    expect(out.endsWith("\n")).toBe(true);
  });

  it("returns an empty string when there are no spans", () => {
    expect(spansToJsonl("run_1", [])).toBe("");
  });
});
