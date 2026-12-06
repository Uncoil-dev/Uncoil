import { describe, expect, it, vi } from "vitest";
import { GuardStopError, SpendGuard, fingerprint, type GuardStep } from "../src/guard";

const llm: GuardStep = { name: "chat", type: "llm", input: "plan the trip" };
const tool = (input: unknown): GuardStep => ({ name: "search", type: "tool", input });

function run(guard: SpendGuard, step: GuardStep, result: Parameters<SpendGuard["afterStep"]>[1] = {}) {
  const reserved = guard.beforeStep(step);
  guard.afterStep(step, result, reserved);
}

function stopOf(fn: () => unknown) {
  try { fn(); } catch (error) { expect(error).toBeInstanceOf(GuardStopError); return (error as GuardStopError).receipt; }
  throw new Error("expected the guard to stop the run");
}

describe("cost cap", () => {
  it("refuses the step that would cross the cap, using the largest step so far as the reservation", () => {
    const guard = new SpendGuard({ maxCostUsd: 1 }, { runId: "run-1", agent: "planner" });
    run(guard, llm, { costUsd: 0.4, inputTokens: 100, outputTokens: 20, output: "a" });
    run(guard, { ...llm, input: "next" }, { costUsd: 0.3, output: "b" });
    const receipt = stopOf(() => guard.beforeStep({ ...llm, input: "third" }));
    expect(receipt).toMatchObject({
      primitive: "cost_cap", reason: "max_cost_usd", threshold: 1, failedClosed: false,
      runId: "run-1", agent: "planner", attemptedStep: { name: "chat", type: "llm" },
      spent: { costUsd: 0.7, tokens: 120, steps: 2 },
    });
    expect(receipt.observed).toBeCloseTo(1.1);
    expect(receipt.trail).toHaveLength(2);
  });

  it("counts reservations of steps still in flight, so parallel calls cannot overshoot together", () => {
    const guard = new SpendGuard({ maxCostUsd: 1, estimateCostUsd: () => 0.4 });
    guard.beforeStep(tool(1));
    guard.beforeStep(tool(2));
    expect(stopOf(() => guard.beforeStep(tool(3))).reason).toBe("max_cost_usd");
  });

  it("stops on token, step and time ceilings", () => {
    const tokens = new SpendGuard({ maxTokens: 50 });
    run(tokens, llm, { inputTokens: 40, outputTokens: 10 });
    expect(stopOf(() => tokens.beforeStep(llm))).toMatchObject({ reason: "max_tokens", threshold: 50, observed: 50 });

    const steps = new SpendGuard({ maxSteps: 1, loop: false });
    run(steps, llm);
    expect(stopOf(() => steps.beforeStep(llm))).toMatchObject({ reason: "max_steps", threshold: 1, observed: 2 });

    vi.useFakeTimers();
    try {
      const time = new SpendGuard({ maxDurationMs: 1_000 });
      vi.advanceTimersByTime(1_000);
      expect(stopOf(() => time.beforeStep(llm)).reason).toBe("max_duration_ms");
    } finally { vi.useRealTimers(); }
  });
});

describe("loop stop", () => {
  it("trips before a fourth identical call that keeps returning the same result", () => {
    const guard = new SpendGuard();
    for (let i = 0; i < 3; i++) run(guard, tool({ q: "weather oslo" }), { output: "no results" });
    const receipt = stopOf(() => guard.beforeStep(tool({ q: "weather oslo" })));
    expect(receipt).toMatchObject({ primitive: "loop_stop", reason: "repeated_action", threshold: 3 });
  });

  it("allows the same call while its results change", () => {
    const guard = new SpendGuard();
    for (let page = 0; page < 6; page++) run(guard, tool({ q: "docs" }), { output: `page ${page}` });
    expect(() => guard.beforeStep(tool({ q: "docs" }))).not.toThrow();
  });

  it("treats calls that differ only by ids or timestamps as the same", () => {
    expect(fingerprint({ at: "2026-12-06T01:00:00.000Z", id: "5f0c3e9a-1b2c-4d5e-8f90-123456789abc" }))
      .toBe(fingerprint({ id: "0a0b0c0d-1111-2222-3333-444455556666", at: "2026-12-07T09:30:12Z" }));
    expect(fingerprint("page 1")).not.toBe(fingerprint("page 2"));
  });

  it("trips on an oscillating A, B, A, B cycle", () => {
    const guard = new SpendGuard();
    for (let i = 0; i < 3; i++) {
      run(guard, tool("open file"), { output: "draft" });
      run(guard, llm, { output: "rewrite it" });
    }
    expect(stopOf(() => guard.beforeStep(tool("open file")))).toMatchObject({ primitive: "loop_stop", reason: "action_cycle" });
  });

  it("trips when different calls keep failing with the same error", () => {
    const guard = new SpendGuard();
    ["a", "b", "c"].forEach((q) => run(guard, tool(q), { error: new Error("rate limited, retry after 30s") }));
    const receipt = stopOf(() => guard.beforeStep(tool("d")));
    expect(receipt).toMatchObject({ primitive: "loop_stop", reason: "repeated_error" });
    expect(receipt.trail.at(-1)?.error).toContain("rate limited");
  });
});

describe("kill switch", () => {
  it("stops mid-run, aborts in-flight work, and keeps refusing until a new run", () => {
    const onStop = vi.fn();
    const guard = new SpendGuard({ onStop }, { runId: "run-9" });
    const inFlight = guard.beforeStep(llm);
    guard.checkpoint({ done: ["step 1"] });
    guard.kill("Stopped from the dashboard.");
    expect(guard.signal.aborted).toBe(true);
    guard.afterStep(llm, { costUsd: 0.2 }, inFlight);
    const receipt = stopOf(() => guard.beforeStep(tool("next")));
    expect(receipt).toMatchObject({ primitive: "kill_switch", reason: "killed", message: "Stopped from the dashboard.", checkpoint: { done: ["step 1"] } });
    expect(stopOf(() => guard.beforeStep(tool("again")))).toBe(receipt);
    expect(onStop).toHaveBeenCalledTimes(1);
  });
});

describe("fail closed", () => {
  it("stops the run with a receipt when a check throws", () => {
    const guard = new SpendGuard({ maxCostUsd: 5, estimateCostUsd: () => { throw new Error("price table missing"); } });
    const receipt = stopOf(() => guard.beforeStep(llm));
    expect(receipt).toMatchObject({ primitive: "cost_cap", reason: "check_failed", failedClosed: true });
    expect(receipt.message).toContain("price table missing");
    expect(() => guard.beforeStep(tool("x"))).toThrow(GuardStopError);
  });

  it("treats a nonsense estimate as a failed check", () => {
    const guard = new SpendGuard({ maxCostUsd: 5, estimateCostUsd: () => Number.NaN });
    expect(stopOf(() => guard.beforeStep(llm))).toMatchObject({ reason: "check_failed", failedClosed: true });
  });
});
