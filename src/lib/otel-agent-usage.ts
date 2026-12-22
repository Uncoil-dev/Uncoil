/** The usage one step adds to its run, and where the step sits. */
export type StepUsage = { spanId: string; parentSpanId: string; inputTokens: number; outputTokens: number; costUsd: number };

/**
 * An agent step reports the total usage of everything inside it, and the model calls inside report the same usage again.
 * This takes what the steps inside already count off each agent step, so a run adds up once. An agent step whose
 * model calls never arrived keeps its full usage.
 *
 * `parents` holds every known step, also ones that are not stored, so a gap does not hide what is inside an agent.
 */
export function takeOffUsageInside(agents: StepUsage[], steps: StepUsage[], parents: Map<string, string>) {
  const above = (spanId: string) => {
    const chain = new Set<string>();
    for (let id = parents.get(spanId); id && !chain.has(id); id = parents.get(id)) chain.add(id);
    return chain;
  };
  const chains = new Map(steps.map((step) => [step, above(step.spanId)]));
  // Innermost first: an outer agent takes off only what an agent inside it still counts.
  const innermostFirst = [...agents].sort((a, b) => (chains.get(b)?.size ?? 0) - (chains.get(a)?.size ?? 0));
  for (const agent of innermostFirst) {
    // Everything in the run is inside its root.
    const inside = steps.filter((step) => step.spanId !== agent.spanId && (!agent.parentSpanId || chains.get(step)!.has(agent.spanId)));
    const sum = (key: "inputTokens" | "outputTokens" | "costUsd") => inside.reduce((total, step) => total + step[key], 0);
    const reportedTokens = agent.inputTokens + agent.outputTokens > 0;
    const cost = Math.max(0, agent.costUsd - sum("costUsd"));
    agent.inputTokens = Math.max(0, agent.inputTokens - sum("inputTokens"));
    agent.outputTokens = Math.max(0, agent.outputTokens - sum("outputTokens"));
    agent.costUsd = reportedTokens && agent.inputTokens + agent.outputTokens === 0 ? 0 : cost;
  }
}
