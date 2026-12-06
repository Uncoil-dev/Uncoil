/** The example planner run in the Spend Guard section: each step's cost in dollars, then the call the guard refuses. */
export const CAP = 2;
export const STEPS: readonly { name: string; type: "llm" | "tool"; cost: number }[] = [
  { name: "plan_next", type: "llm", cost: 0.12 },
  { name: "search_docs", type: "tool", cost: 0 },
  { name: "plan_next", type: "llm", cost: 0.19 },
  { name: "search_docs", type: "tool", cost: 0 },
  { name: "plan_next", type: "llm", cost: 0.24 },
  { name: "draft_answer", type: "llm", cost: 0.27 },
  { name: "plan_next", type: "llm", cost: 0.29 },
  { name: "search_docs", type: "tool", cost: 0 },
  { name: "plan_next", type: "llm", cost: 0.31 },
  { name: "draft_answer", type: "llm", cost: 0.13 },
  { name: "plan_next", type: "llm", cost: 0.31 },
];

/**
 * Where the guard stops this run, by the SDK's rule: before each model call it reserves the cost of the most
 * expensive call so far and refuses the step if that would cross the cap. Returns the 1-based refused step.
 */
export function guardStop(steps: readonly { type: string; cost: number }[], cap: number) {
  let spent = 0;
  let priciest = 0;
  for (let i = 0; i <= steps.length; i++) {
    const next = steps[i];
    const reserve = !next || next.type === "llm" ? priciest : 0;
    if (spent + reserve > cap + 1e-9) return { step: i + 1, spent, reserve };
    if (!next) return null;
    spent += next.cost;
    priciest = Math.max(priciest, next.type === "llm" ? next.cost : 0);
  }
  return null;
}
