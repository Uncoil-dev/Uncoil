import { describe, expect, it } from "vitest";
import { GuardStopError, SpendGuard, resolveGuard, type GuardStep } from "../../../../../packages/ts-sdk/src/guard";
import { CAP_STOP, KILL_STOP, LOOP_STOP } from "./spend-guard-data";

/** Plays steps through a guard and returns the message it stops with, without the docs link. */
function stopLine(guard: SpendGuard, steps: { step: GuardStep; cost?: number; tokens?: number; output?: unknown }[]) {
  for (const { step, cost, tokens, output } of steps) {
    try {
      const reserved = guard.beforeStep(step);
      guard.afterStep(step, { costUsd: cost, inputTokens: tokens, output }, reserved);
    } catch (error) {
      if (error instanceof GuardStopError) return error.message.replace(/ See https:\/\/\S+$/, "");
      throw error;
    }
  }
  return undefined;
}

describe("Spend Guard section stop lines", () => {
  it("match what the guard prints when a search repeats", () => {
    const search = { step: { name: "search_docs", type: "tool", input: { q: "refund window" } }, output: { hits: [] } };
    const line = stopLine(new SpendGuard(resolveGuard("safe")), [
      { step: { name: "gpt-4.1-mini", type: "llm", input: { q: "refund for ORD-69446" } }, cost: 0.00024, output: { tool: "search_docs" } },
      search, search, search, search,
    ]);
    expect(line).toBe(LOOP_STOP);
  });

  it("match what the guard prints when the next call would cross $5", () => {
    const calls = Array.from({ length: 6 }, (_, i) => ({ step: { name: "gpt-4.1", type: "llm", input: { page: i + 1 } }, cost: 1.18, tokens: 142_500, output: { i } }));
    expect(stopLine(new SpendGuard(resolveGuard("safe")), calls)).toBe(CAP_STOP);
  });

  it("match what the guard prints when an agent is switched off", () => {
    const guard = new SpendGuard(resolveGuard("safe"), { agent: "support-agent" });
    guard.kill('Agent "support-agent" stopped by kill switch.', "agent");
    expect(stopLine(guard, [{ step: { name: "gpt-4.1", type: "llm" } }])).toBe(KILL_STOP);
  });
});
