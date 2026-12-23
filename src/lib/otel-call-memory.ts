import { toolsToldTo } from "./otel-pipecat.ts";

/** The steps that hold what the caller said, and one try at a model request. */
const STEPS: Record<string, { words: string; request: string }> = {
  pipecat: { words: "stt", request: "llm" },
  "livekit-agents": { words: "user_turn", request: "llm_request_run" },
};
const ERROR_STATUS = 2;

type Span = Parameters<typeof toolsToldTo>[0];
type ResourceSpans = { scopeSpans?: { scope?: { name?: string }; spans?: Span[] }[] };
/**
 * `tools` has the request that first reported each tool call. `answered` and `failed` are when the latest working and the
 * latest failed model request started, and `words` when the caller spoke after the working one.
 */
type State = { tools: Record<string, string>; answered?: number; failed?: number; words: number[] };
type Steps = { requests: Span[]; words: Span[] };
const MAX_WORDS = 200;

export type CallMemory = {
  toolOwner: (traceId: string, toolCallId: string) => string | undefined;
  /** True when a model request failed and none has worked since the caller spoke before it. */
  endedUnanswered: (traceId: string) => boolean;
};

function parse(state: string | null): State | undefined {
  try {
    const parsed = JSON.parse(state ?? "null") as State | null;
    return parsed?.tools && parsed.words ? parsed : undefined;
  } catch {
    return undefined;
  }
}

const startOf = (span: Span) => Number(span.startTimeUnixNano ?? 0) || 0;
const later = (a: number | undefined, b: number) => Math.max(a ?? b, b);

/** Adds the steps of one export to what earlier exports of the call left behind. The same export again changes nothing. */
function withSteps(known: State | undefined, { requests, words }: Steps): State {
  const state: State = { ...known, tools: { ...known?.tools }, words: [...(known?.words ?? []), ...words.map(startOf)] };
  for (const span of requests) {
    // A model has to ask for a tool first, so what the first request already holds comes from before this call.
    const owner = state.answered === undefined && state.failed === undefined ? "" : span.spanId;
    for (const { id } of toolsToldTo(span)) state.tools[id] ??= owner;
    const outcome = span.status?.code === ERROR_STATUS ? "failed" : "answered";
    state[outcome] = later(state[outcome], startOf(span));
  }
  state.words = [...new Set(state.words)].filter((at) => at > (state.answered ?? -1)).sort((a, b) => a - b).slice(0, MAX_WORDS);
  return state;
}

/**
 * A failed request alone doesn't mean silence: LiveKit keeps testing a broken model while its backup answers, and some
 * agents ask a second model on the side. So the caller must have spoken after the last request that worked.
 */
const endedUnanswered = ({ answered, failed, words }: State) =>
  failed !== undefined && (answered === undefined || (words.length > 0 && words[0] <= failed));

/**
 * A voice call arrives in several exports, a few seconds apart. This keeps what a later export has to know about the
 * earlier ones. `update` changes the stored text of a trace; without it, only the steps of this export are known.
 */
export async function rememberCalls(resourceSpans: ResourceSpans[], update: (traceId: string, change: (state: string | null) => string) => Promise<void>): Promise<CallMemory> {
  const traces = new Map<string, Steps>();
  for (const { scope, spans } of resourceSpans.flatMap((resource) => resource.scopeSpans ?? [])) {
    // Pipecat's call and turns are in a scope of their own.
    const names = STEPS[String(scope?.name).replace(/^pipecat\.turn$/, "pipecat")];
    if (!names) continue;
    for (const span of spans ?? []) {
      const kind = span.name === names.request ? "requests" : span.name === names.words ? "words" : undefined;
      if (!kind && span.parentSpanId) continue;
      const steps = traces.get(span.traceId) ?? { requests: [], words: [] };
      traces.set(span.traceId, steps);
      if (kind) steps[kind].push(span);
    }
  }
  const states = new Map<string, State>();
  await Promise.all([...traces].map(async ([traceId, steps]) => {
    steps.requests.sort((a, b) => startOf(a) - startOf(b));
    states.set(traceId, withSteps(undefined, steps));
    await update(traceId, (stored) => {
      const next = withSteps(parse(stored), steps);
      states.set(traceId, next);
      return JSON.stringify(next);
    }).catch((error) => console.error("A voice call was only read inside this export:", error));
  }));
  return {
    toolOwner: (traceId, id) => states.get(traceId)?.tools[id],
    endedUnanswered: (traceId) => {
      const state = states.get(traceId);
      return state !== undefined && endedUnanswered(state);
    },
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
