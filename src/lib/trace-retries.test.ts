import { expect, test } from "vitest";
import { detectRetries, type RetrySpan } from "./trace-retries";

const step = (spanId: string, second: number, extra: Partial<RetrySpan> = {}): RetrySpan => ({
  spanId, parentSpanId: "root", spanType: "tool", name: "search", input: '{"q":"refund"}',
  createdAt: `2026-01-01T00:00:${String(second).padStart(2, "0")}Z`, ...extra,
});

test("a repeat after a failure is a retry and chains attempts", () => {
  const retries = detectRetries([
    step("a", 1, { errorType: "timeout" }),
    step("b", 2, { errorType: "timeout", input: '{ "q": "refund" }' }),
    step("c", 3),
  ]);
  expect(retries.get("b")).toEqual({ ofSpanId: "a", ofStep: 1, attempt: 2 });
  expect(retries.get("c")).toEqual({ ofSpanId: "b", ofStep: 2, attempt: 3 });
  expect(retries.has("a")).toBe(false);
});

test("repeats after a success, with other input, or under another parent are not retries", () => {
  expect(detectRetries([step("a", 1), step("b", 2)]).size).toBe(0);
  expect(detectRetries([step("a", 1, { errorType: "x" }), step("b", 2, { input: '{"q":"other"}' })]).size).toBe(0);
  expect(detectRetries([step("a", 1, { errorType: "x" }), step("b", 2, { parentSpanId: "other" })]).size).toBe(0);
});
