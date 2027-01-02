import { expect, test } from "vitest";
import { type CallReport, countCallsOnce, forgetSteps } from "./otel-repeated-calls";

// Repeatable random numbers, so a failure can be run again.
function random(seed: number) {
  return () => (seed = (seed * 48271) % 2147483647) / 2147483647;
}

/** Streamed calls side by side: the framework sends no response id, and all calls have the same usage. */
function streamedCalls(count: number, lengthMs: number, next: () => number, clientPriced = 1): CallReport[] {
  const ms = (max: number) => Math.floor(next() * max);
  return Array.from({ length: count }, (_, i) => {
    const startMs = ms(6), endMs = startMs + lengthMs + ms(6);
    const both = { parentSpanId: "root", models: ["gpt-4o"], tokens: "500:38", hasText: false };
    return [
      { ...both, spanId: `client${i}`, scope: "openai", responseId: `r${i}`, startMs: startMs + ms(3), endMs: endMs - ms(3), priced: clientPriced },
      { ...both, spanId: `chain${i}`, scope: "langchain", responseId: "", startMs, endMs, priced: 1 },
    ];
  }).flat();
}

function shuffled<T>(items: T[], next: () => number) {
  return items.map((item) => [next(), item] as const).sort((a, b) => a[0] - b[0]).map(([, item]) => item);
}

test("streamed calls that end at almost the same time count once each, one step at a time in any order", () => {
  for (let seed = 1; seed <= 200; seed++) {
    const next = random(seed * 7919);
    // Half the runs have a client step without a price, so the cost has to come from the framework step.
    const reports = shuffled(streamedCalls(8, 300, next, seed % 2), next);
    let state: string | null = null;
    let tokens = 0, cost = 0;
    for (const report of reports) {
      const result = countCallsOnce(state, [report]);
      state = result.state;
      tokens += Number(result.verdicts.get(report.spanId)!.tokens);
      cost += Number(result.verdicts.get(report.spanId)!.cost);
    }
    expect({ seed, tokens, cost }).toEqual({ seed, tokens: 8, cost: 8 });
  }
});

test("steps that fail to store and are sent again still count once per call", () => {
  for (let seed = 1; seed <= 200; seed++) {
    const next = random(seed * 104729);
    const waiting = shuffled(streamedCalls(6, 300, next, seed % 2), next);
    let state: string | null = null;
    let tokens = 0, cost = 0;
    while (waiting.length > 0) {
      const batch = waiting.splice(0, 1 + Math.floor(next() * 3));
      const result = countCallsOnce(state, batch);
      const failed = batch.filter(() => next() < 0.3);
      state = failed.length > 0 ? forgetSteps(result.state, new Set(failed.map((report) => report.spanId))) : result.state;
      waiting.push(...failed);
      for (const report of batch.filter((sent) => !failed.includes(sent))) {
        tokens += Number(result.verdicts.get(report.spanId)!.tokens);
        cost += Number(result.verdicts.get(report.spanId)!.cost);
      }
    }
    expect({ seed, tokens, cost }).toEqual({ seed, tokens: 6, cost: 6 });
  }
});

test("a step that was looked at before gets the same answer after others were paired again", () => {
  const next = random(42);
  const reports = shuffled(streamedCalls(8, 300, next), next);
  let state: string | null = null;
  const first = new Map<string, unknown>();
  for (const report of reports) {
    const result = countCallsOnce(state, [report]);
    state = result.state;
    first.set(report.spanId, result.verdicts.get(report.spanId));
  }
  expect(countCallsOnce(state, reports).verdicts).toEqual(new Map(first));
});

test("a call without a model name keeps its usage", () => {
  const step = { parentSpanId: "", models: [], startMs: 0, endMs: 9, tokens: "12:0", priced: 1, hasText: true };
  const { state, verdicts } = countCallsOnce(null, [{ ...step, spanId: "client", scope: "openai", responseId: "r1" }]);
  expect(verdicts.get("client")).toMatchObject({ tokens: true, cost: true });
  const second = countCallsOnce(state, [{ ...step, spanId: "framework", scope: "pydantic", responseId: "r1" }]);
  expect(second.verdicts.get("framework")).toMatchObject({ tokens: false, cost: false });
});

test("two instrumentations that give one response id report one call, also when their token counts differ", () => {
  const step = { parentSpanId: "root", models: ["claude-sonnet-5-6"], startMs: 0, endMs: 9, priced: 1, hasText: true, responseId: "m1" };
  const first = { ...step, spanId: "sdk", scope: "com.anthropic.sdk.python", tokens: "1000:50" };
  const second = { ...step, spanId: "openllmetry", scope: "opentelemetry.instrumentation.anthropic", tokens: "1000:51" };
  const counted = { tokens: true, cost: true }, repeat = { tokens: false, cost: false };
  expect(countCallsOnce(null, [first, second]).verdicts.get("openllmetry")).toMatchObject(repeat);
  // In a later export.
  expect(countCallsOnce(countCallsOnce(null, [first]).state, [second]).verdicts.get("openllmetry")).toMatchObject(repeat);
  // One instrumentation that repeats an id reports two calls.
  expect(countCallsOnce(null, [first, { ...second, scope: first.scope }]).verdicts.get("openllmetry")).toMatchObject(counted);
});

test("a response id that a server repeats goes to the call with the same token counts first", () => {
  const step = { parentSpanId: "root", models: ["m"], startMs: 0, endMs: 9, priced: 1, hasText: true, responseId: "r" };
  const calls = [{ ...step, spanId: "a1", scope: "a", tokens: "10:1" }, { ...step, spanId: "a2", scope: "a", tokens: "900:9" }];
  const { state } = countCallsOnce(null, calls);
  const later = countCallsOnce(state, [{ ...step, spanId: "b2", scope: "b", tokens: "900:9" }]);
  const members = (JSON.parse(later.state) as { tokens: string; members: unknown[] }[]).map((call) => [call.tokens, call.members.length]);
  expect(members).toEqual([["10:1", 1], ["900:9", 2]]);
});
