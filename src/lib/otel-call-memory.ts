import { toolsToldTo } from "./otel-pipecat.ts";

/** One try at a model request in a voice call: Pipecat has a step per request, LiveKit one per try. */
const MODEL_TRIES: Record<string, string> = { pipecat: "llm", "livekit-agents": "llm_request_run" };
const ERROR_STATUS = 2;

type Span = Parameters<typeof toolsToldTo>[0];
type ResourceSpans = { scopeSpans?: { scope?: { name?: string }; spans?: Span[] }[] };
/** `tools` has the request that first reported each tool call. `last` is the latest try at a model request. */
type State = { tools: Record<string, string>; last?: { at: number; failed: boolean } };

export type CallMemory = {
  toolOwner: (traceId: string, toolCallId: string) => string | undefined;
  /** True when the newest model request of the call failed. */
  endedUnanswered: (traceId: string) => boolean;
};

function parse(state: string | null): State | undefined {
  try {
    const parsed = JSON.parse(state ?? "null") as State | null;
    return parsed?.tools ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/** Adds the requests of one export to what earlier exports of the call left behind. The same export again changes nothing. */
function withTries(known: State | undefined, tries: Span[]): State {
  const state: State = { tools: { ...known?.tools }, last: known?.last };
  for (const span of tries) {
    // A model has to ask for a tool first, so what the first request already holds comes from before this call.
    const owner = state.last ? span.spanId : "";
    for (const { id } of toolsToldTo(span)) state.tools[id] ??= owner;
    const at = Number(span.startTimeUnixNano ?? 0);
    if (!state.last || at >= state.last.at) state.last = { at, failed: span.status?.code === ERROR_STATUS };
  }
  return state;
}

/**
 * A voice call arrives in several exports, a few seconds apart. This keeps what a later export has to know about the
 * earlier ones. `update` changes the stored text of a trace; without it, only the steps of this export are known.
 */
export async function rememberCalls(resourceSpans: ResourceSpans[], update: (traceId: string, change: (state: string | null) => string) => Promise<void>): Promise<CallMemory> {
  const tries = new Map<string, Span[]>();
  const traces = new Set<string>();
  for (const { scope, spans } of resourceSpans.flatMap((resource) => resource.scopeSpans ?? [])) {
    const name = scope?.name ?? "";
    if (!name.startsWith("pipecat") && name !== "livekit-agents") continue;
    for (const span of spans ?? []) {
      if (span.name === MODEL_TRIES[name]) tries.set(span.traceId, [...(tries.get(span.traceId) ?? []), span]);
      if (span.name === MODEL_TRIES[name] || !span.parentSpanId || span.name === "agent_session") traces.add(span.traceId);
    }
  }
  const states = new Map<string, State>();
  await Promise.all([...traces].map(async (traceId) => {
    const inOrder = (tries.get(traceId) ?? []).sort((a, b) => Number(a.startTimeUnixNano ?? 0) - Number(b.startTimeUnixNano ?? 0));
    states.set(traceId, withTries(undefined, inOrder));
    await update(traceId, (stored) => {
      const next = withTries(parse(stored), inOrder);
      states.set(traceId, next);
      return JSON.stringify(next);
    }).catch((error) => console.error("A voice call was only read inside this export:", error));
  }));
  return {
    toolOwner: (traceId, id) => states.get(traceId)?.tools[id],
    endedUnanswered: (traceId) => states.get(traceId)?.last?.failed ?? false,
  };
}

/** Fails the step that ends a call whose last model request failed. Pipecat and LiveKit end such a call like any other. */
export function failUnanswered<S extends Span, T extends { scopeSpans?: { scope?: { name?: string }; spans?: S[] }[] }>(resourceSpans: T[], memory: CallMemory): T[] {
  return resourceSpans.map((resource) => ({
    ...resource,
    scopeSpans: resource.scopeSpans?.map((scope) => ({
      ...scope,
      spans: scope.spans?.map((span) => span.parentSpanId || span.status?.code === ERROR_STATUS || !memory.endedUnanswered(span.traceId) ? span : {
        ...span,
        status: { code: ERROR_STATUS, message: "The call ended on a failed model request." },
        events: [...(Array.isArray(span.events) ? span.events : []), { name: "exception", attributes: [{ key: "exception.type", value: { stringValue: "no_answer" } }] }],
      }),
    })),
  }));
}
