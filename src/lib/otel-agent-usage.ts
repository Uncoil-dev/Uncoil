/** Metadata key holding the trace of a step whose run id was set by the sender. */
export const TRACE_ID_KEY = "otel.trace_id";

/** The usage one step adds to its run, and where the step sits. */
export type StepUsage = { spanId: string; parentSpanId: string; inputTokens: number; outputTokens: number; costUsd: number };

/**
 * An agent step reports the total usage of everything inside it, and the model calls inside report the same usage again.
 * This takes what the steps inside already count off each agent step, so a run adds up once. An agent step whose
 * model calls never arrived keeps its full usage.
 *
 * `parents` holds every known step, also ones that are not stored, so a gap does not hide what is inside an agent.
 */
export function takeOffUsageInside(agents: StepUsage[], steps: StepUsage[], parents: Map<string, string>, traceOf: (step: StepUsage) => string) {
  const above = (spanId: string) => {
    const chain = new Set<string>();
    for (let id = parents.get(spanId); id && !chain.has(id); id = parents.get(id)) chain.add(id);
    return chain;
  };
  const chains = new Map(steps.map((step) => [step, above(step.spanId)]));
  // Innermost first: an outer agent takes off only what an agent inside it still counts.
  const innermostFirst = [...agents].sort((a, b) => (chains.get(b)?.size ?? 0) - (chains.get(a)?.size ?? 0));
  for (const agent of innermostFirst) {
    // Every step with a parent is inside the root of its trace, unless it is known to sit under another root.
    // A run can hold several traces, for example one per turn.
    const underRoot = (step: StepUsage) => {
      const top = [...chains.get(step)!].at(-1);
      return traceOf(step) === traceOf(agent) && (top === agent.spanId || top === undefined || parents.get(top) !== "");
    };
    const inside = steps.filter((step) => step.parentSpanId && step.spanId !== agent.spanId
      && (agent.parentSpanId ? chains.get(step)!.has(agent.spanId) : underRoot(step)));
    const sum = (key: "inputTokens" | "outputTokens" | "costUsd") => inside.reduce((total, step) => total + step[key], 0);
    const reportedTokens = agent.inputTokens + agent.outputTokens > 0;
    const cost = Math.max(0, agent.costUsd - sum("costUsd"));
    agent.inputTokens = Math.max(0, agent.inputTokens - sum("inputTokens"));
    agent.outputTokens = Math.max(0, agent.outputTokens - sum("outputTokens"));
    agent.costUsd = reportedTokens && agent.inputTokens + agent.outputTokens === 0 ? 0 : cost;
  }
}

/** A model step, with what tells two reports of the same call apart from two calls. */
export type ModelCall = {
  step: StepUsage & { input: string; output: string; metadata: unknown };
  traceId: string; scope: string; responseId: string;
};

/**
 * A framework and the model client under it can both report the same call, each through its own instrumentation.
 * The call is counted on one of the two steps, preferably one whose sender gave the cost, then one
 * with a list price, then one with text. The other adds nothing.
 *
 * Two steps are the same call when different instrumentations in one trace report the same usage and the same
 * response id. Without an id on both, one must sit directly inside the other.
 */
export function countRepeatedCallsOnce(calls: ModelCall[]) {
  const counted: { call: ModelCall; scopes: Set<string> }[] = [];
  const rank = ({ step }: ModelCall) =>
    (step.costUsd > 0 ? ((step.metadata as Record<string, unknown>).costSource ? 2 : 4) : 0) + (step.input || step.output ? 1 : 0);
  for (const call of [...calls].sort((a, b) => rank(b) - rank(a))) {
    const { step, traceId, scope, responseId } = call;
    const same = counted.find(({ call: other, scopes }) => other.traceId === traceId && !scopes.has(scope)
      && other.step.inputTokens === step.inputTokens && other.step.outputTokens === step.outputTokens
      && (responseId && other.responseId
        ? responseId === other.responseId
        : step.parentSpanId === other.step.spanId || other.step.parentSpanId === step.spanId));
    if (!same) {
      counted.push({ call, scopes: new Set([scope]) });
      continue;
    }
    same.scopes.add(scope);
    // The counted step says where the cost came from, or that its price is unknown.
    const metadata = { ...(step.metadata as Record<string, unknown>) };
    delete metadata.costSource;
    Object.assign(step, { inputTokens: 0, outputTokens: 0, costUsd: 0, metadata });
  }
}
