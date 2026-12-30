import { describe, expect, it } from "vitest";
import { criticalPath, criticalSteps, slowestStep, type CriticalPathSpan, timeOutsideSteps } from "./trace-critical-path";

const span = (spanId: string, startMs: number, latencyMs: number, parentSpanId = ""): CriticalPathSpan => ({
  spanId, parentSpanId, spanType: "tool_call", label: spanId, startMs, latencyMs, costUsd: 0,
});

describe("criticalPath", () => {
  it("returns an empty result for no spans", () => {
    expect(criticalPath([])).toMatchObject({ wallClockMs: 0, path: [], parallelism: 0 });
  });

  it("follows a serial chain and reports waiting time between steps", () => {
    const result = criticalPath([span("a", 0, 100), span("b", 150, 200), span("c", 400, 100)]);
    expect(result.path.map((s) => s.spanId)).toEqual(["a", "b", "c"]);
    expect(result.wallClockMs).toBe(500);
    expect(result.busyMs).toBe(400);
    expect(result.idleMs).toBe(100);
  });

  it("skips the shorter of two parallel spans", () => {
    const result = criticalPath([span("start", 0, 50), span("slow", 50, 300), span("fast", 50, 100), span("end", 350, 50)]);
    expect(result.path.map((s) => s.spanId)).toEqual(["start", "slow", "end"]);
    expect(result.pathSpanIds.has("fast")).toBe(false);
    expect(result.parallelism).toBeGreaterThan(1);
  });

  it("ignores spans that only wrap other spans", () => {
    const result = criticalPath([span("root", 0, 500), span("a", 0, 200, "root"), span("b", 200, 300, "root")]);
    expect(result.path.map((s) => s.spanId)).toEqual(["a", "b"]);
  });

  it("ranks bottlenecks by duration with their share of the run", () => {
    const result = criticalPath([span("a", 0, 100), span("b", 100, 300), span("c", 400, 100)]);
    expect(result.bottlenecks[0]).toMatchObject({ spanId: "b", share: 0.6 });
  });
});

describe("slowestStep", () => {
  const step = (spanId: string, createdAt: string, latencyMs: number, parentSpanId = "") => ({ spanId, parentSpanId, spanType: "tool_call", createdAt, latencyMs, costUsd: 0 });

  it("picks the longest step on the critical path from stored timestamps, never the wrapping root", () => {
    const result = slowestStep([
      step("root", "2026-11-26 10:00:00", 9000),
      step("plan", "2026-11-26 10:00:00", 1000, "root"),
      step("search", "2026-11-26 10:00:01", 6500, "root"),
      step("answer", "2026-11-26T10:00:07.500Z", 1500, "root"),
    ]);
    expect(result).toEqual({ spanId: "search", latencyMs: 6500 });
  });

  it("returns null when there is nothing to compare", () => {
    expect(slowestStep([])).toBeNull();
    expect(slowestStep([step("only", "2026-11-26 10:00:00", 400)])).toBeNull();
  });
});

describe("a fast run with most of its time between steps", () => {
  const at = (ms: number) => new Date(Date.parse("2026-12-30T01:00:00.100Z") + ms).toISOString();
  const step = (spanId: string, startMs: number, latencyMs: number, parentSpanId = "root") => ({ spanId, parentSpanId, spanType: "tool_call", createdAt: at(startMs), latencyMs });
  const refund = [step("root", 0, 43, ""), step("chat", 5, 1), step("look_up_order", 20, 1), step("chat2", 30, 0), step("refund_order", 42, 0)];

  it("names no slowest step when none stands out", () => {
    expect(slowestStep(refund)).toBeNull();
    expect(slowestStep([step("root", 0, 6000, ""), step("a", 0, 3000), step("b", 3000, 2800)])).toBeNull();
    expect(slowestStep([step("root", 0, 60_000, ""), step("a", 0, 3000), step("b", 3000, 100)])).toBeNull();
  });

  it("measures the time no step covers", () => {
    expect(timeOutsideSteps(refund)).toBe(41);
  });

  it("counts steps that overlap once, and leaves out small gaps", () => {
    expect(timeOutsideSteps([step("root", 0, 1000, ""), step("a", 0, 400), step("b", 200, 400), step("c", 100, 100)])).toBe(400);
    expect(timeOutsideSteps([step("root", 0, 1000, ""), step("a", 0, 900)])).toBeNull();
    expect(timeOutsideSteps([step("root", 0, 6, ""), step("a", 1, 1)])).toBeNull();
  });

  it("stays quiet when start times were stored in whole seconds", () => {
    const old = (spanId: string, createdAt: string, latencyMs: number, parentSpanId = "root") => ({ spanId, parentSpanId, spanType: "tool_call", createdAt, latencyMs });
    expect(timeOutsideSteps([old("root", "2026-11-26 10:00:00", 2000, ""), old("a", "2026-11-26 10:00:00", 300)])).toBeNull();
  });
});

describe("criticalSteps", () => {
  const step = (spanId: string, createdAt: string, latencyMs: number, parentSpanId = "") => ({ spanId, parentSpanId, spanType: "tool_call", createdAt, latencyMs, costUsd: 0 });

  it("marks the steps that set the duration and leaves out a parallel step that finished early", () => {
    const { ids, slowestId } = criticalSteps([
      step("root", "2026-11-26 10:00:00", 5000),
      step("fast", "2026-11-26 10:00:00", 500, "root"),
      step("slow", "2026-11-26 10:00:00", 4000, "root"),
      step("answer", "2026-11-26 10:00:04", 1000, "root"),
    ]);
    expect([...ids].sort()).toEqual(["answer", "slow"]);
    expect(slowestId).toBe("slow");
  });

  it("marks nothing for a single step", () => {
    expect(criticalSteps([step("only", "2026-11-26 10:00:00", 400)]).ids.size).toBe(0);
  });

  it("walks a 20,000-step chain in one pass", () => {
    const start = Date.parse("2026-11-26T10:00:00Z");
    const spans = Array.from({ length: 20_000 }, (_, i) => step(`s${i}`, new Date(start + i * 10).toISOString(), 10));
    const began = performance.now();
    const { ids } = criticalSteps([...spans, step("side", new Date(start).toISOString(), 5)]);
    expect(ids.size).toBe(20_000);
    expect(performance.now() - began).toBeLessThan(500);
  });
});
