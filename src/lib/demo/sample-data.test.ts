import { describe, expect, it } from "vitest";
import { buildSampleSpans, SAMPLE_ENVIRONMENT, SAMPLE_TAG } from "./sample-data";

describe("sample data", () => {
  const now = Date.parse("2026-12-09T12:00:00Z");
  const spans = buildSampleSpans("proj_1", now);

  it("labels every step as sample data of the target project", () => {
    expect(spans.length).toBeGreaterThan(40);
    for (const span of spans) {
      expect(span.projectId).toBe("proj_1");
      expect(span.environment).toBe(SAMPLE_ENVIRONMENT);
      expect(span.tags).toContain(SAMPLE_TAG);
      expect(span.runId.startsWith("sample_")).toBe(true);
      expect(span.metadata.sample).toBe(true);
    }
  });

  it("includes failed runs and keeps parent links inside the sample set", () => {
    expect(spans.some((span) => span.errorType !== "")).toBe(true);
    const ids = new Set(spans.map((span) => span.spanId));
    for (const span of spans) if (span.parentSpanId) expect(ids.has(span.parentSpanId)).toBe(true);
  });

  it("leaves out the demo's two linked runs, which are not part of the support agent example", () => {
    expect(spans.some((span) => /retry_that_worked|booking_call/.test(span.runId))).toBe(false);
  });

  it("is deterministic for the same moment", () => {
    expect(buildSampleSpans("proj_1", now).map((s) => s.spanId)).toEqual(spans.map((s) => s.spanId));
  });
});
