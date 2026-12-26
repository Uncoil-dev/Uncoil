import type { UncoilClient } from "../index";
import type { Observation } from "./observation";

/** A processor of ours that records a trace, with the model calls that `init()` saw in it, by span id. */
type Recording = {
  client: UncoilClient;
  /** A call is there as soon as it is made, and undefined until its details are known or when the guard refused it. */
  calls: Map<string, Observation | undefined>;
  /** The run's guard hears of this span's call from `init()`. */
  leaveGuard(spanId: string): void;
};

/**
 * The traces of the OpenAI Agents SDK that processors of ours record right now, by trace id, with the client each of them
 * records for. Each keeps the model calls that `init()` saw, by span id, because the span itself leaves things out.
 */
export const openAgentTraces = new Map<string, Map<object, Recording>>();

/**
 * When a model of the OpenAI Agents SDK makes this call and a processor of ours records it for the same client: a function
 * that takes the call. From 0.4 on, that SDK keeps the running span in an AsyncLocalStorage that all its copies share under
 * this symbol. The processor hears of a span only after its call has started, so the trace tells whether it records it.
 * Only the first call of a span: a model of the app's own can make more, and `init()` records those itself, so that each counts.
 */
export function calledByAgentModel(client: UncoilClient): ((call: Observation) => void) | undefined {
  if (!openAgentTraces.size) return undefined;
  try {
    const store = (globalThis as any)[Symbol.for("openai.agents.core.asyncLocalStorage")]?.getStore?.();
    const span = store?.active === true ? store.span : undefined;
    if (!["generation", "response"].includes(span?.spanData?.type)) return undefined;
    const recording = [...(openAgentTraces.get(span.traceId)?.values() ?? [])].filter((each) => each.client === client && !each.calls.has(span.spanId));
    for (const each of recording) {
      each.calls.set(span.spanId, undefined);
      each.leaveGuard(span.spanId);
    }
    return recording.length ? (call) => { for (const { calls } of recording) calls.set(span.spanId, call); } : undefined;
  } catch {
    return undefined;
  }
}
