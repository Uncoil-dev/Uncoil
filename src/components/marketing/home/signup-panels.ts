// What the "after you sign up" section draws, computed from the visitor's example run so every
// number on the three panels is the run's own: the costs screen, an alert and Ask AI. Plans are
// read from src/lib/pricing-plans.ts, so a plan that gains or loses one of these says so here.

import { plans } from "../../../lib/pricing-plans.ts";
import { SUGGESTED_QUESTIONS } from "../../../lib/ask-ai.ts";
import { modelCalls, tokens, totalCost, usd, type ExampleSpan } from "./run-data.ts";
import type { Case } from "./cases.ts";

const firstPlanWith = (feature: RegExp) => plans.find((p) => p.features.some((f) => feature.test(f)));

/** The cheapest plan that has a feature, as the page names it: "On every plan" or "From Pro, $19 a month". */
export function planFor(feature: RegExp) {
  const p = firstPlanWith(feature);
  if (!p) return null;
  return p.monthly === 0 ? "On every plan" : `From ${p.name}, $${p.monthly} a month`;
}

export const PLAN_NOTES = {
  cost: () => planFor(/^Cost visibility/),
  alerts: () => planFor(/^Alerts/),
  ask: () => `Ready-made questions on ${firstPlanWith(/^Ready-made Ask AI/)?.name ?? "Free"}, any question from ${firstPlanWith(/^Ask AI, any question/)?.name ?? "Pro"}`,
} as const;

const modelCallsOf = (run: readonly ExampleSpan[]) => run.filter((s) => s.spanType === "llm_call");

/**
 * The run of model calls under one retry step, when there is one: the costs screen brackets them
 * under a label that reads as the fix section's, "7 retries, $0.41 of it". Null when the run has
 * no such loop (a hung tool, the wrong tool).
 */
function retryGroup(run: readonly ExampleSpan[], calls: readonly ExampleSpan[]) {
  const loop = run.find((s) => /retry/i.test(s.name) && calls.filter((k) => k.parentSpanId === s.spanId).length >= 3);
  if (!loop) return null;
  const at = calls.map((k, i) => (k.parentSpanId === loop.spanId ? i : -1)).filter((i) => i >= 0);
  if (at[at.length - 1] - at[0] !== at.length - 1) return null;
  const cost = at.reduce((n, i) => n + calls[i].costUsd, 0);
  return { from: at[0], count: at.length, label: `${at.length} retries, ${usd(cost)} of it` };
}

/** The Costs screen: the run's total, then what each model call cost, in run order. */
export function costPanel(c: Case) {
  const calls = modelCallsOf(c.run);
  const max = Math.max(...calls.map((s) => s.costUsd));
  return {
    retries: retryGroup(c.run, calls),
    total: usd(totalCost(c.run)),
    calls: calls.length,
    tokens: calls.reduce((n, s) => n + tokens(s), 0),
    rows: calls.map((s, i) => ({ n: i + 1, id: s.spanId, cost: s.costUsd, label: usd(s.costUsd), share: s.costUsd / max })),
  };
}

/** The Alerts screen: a failed-runs rule, the alert it opened and what the message says. */
export function alertPanel(c: Case) {
  const failed = c.run.find((s) => s.errorType);
  const failedRuns = failed ? 1 : 0;
  const limit = 0;
  return {
    rule: { name: "Failed runs", metric: "Failed runs", limit, window: "1 hour", to: "Slack and email" },
    value: failedRuns,
    message: `Failed runs: ${failedRuns} failed run in the last hour (limit ${limit}).`,
    runId: c.runId,
    agent: c.agent,
    step: failed?.name ?? "",
    error: failed ? `${failed.errorType} · ${failed.errorMessage}` : "",
  };
}

/** The Ask AI screen: the ready-made questions and the answer to the cost question, worked out from the run. */
export function askPanel(c: Case) {
  const calls = modelCallsOf(c.run);
  const groups = new Map<string, ExampleSpan[]>();
  for (const s of calls) groups.set(s.parentSpanId, [...(groups.get(s.parentSpanId) ?? []), s]);
  const parent = (id: string) => c.run.find((s) => s.spanId === id);
  const [pid, top] = [...groups].sort((a, b) => b[1].reduce((n, s) => n + s.costUsd, 0) - a[1].reduce((n, s) => n + s.costUsd, 0))[0];
  const part = top.reduce((n, s) => n + s.costUsd, 0);
  const where = parent(pid)?.name ?? "the run";
  return {
    question: SUGGESTED_QUESTIONS[2],
    questions: SUGGESTED_QUESTIONS,
    part: usd(part),
    total: usd(totalCost(c.run)),
    count: top.length,
    of: modelCalls(c.run),
    answer: `${top.length} of the run's ${modelCalls(c.run)} model ${modelCalls(c.run) === 1 ? "call" : "calls"}, all under ${where}, cost ${usd(part)} of ${usd(totalCost(c.run))}.`,
  };
}
