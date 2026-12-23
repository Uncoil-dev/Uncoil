import { isSilentTurn } from "./otel-livekit.ts";
import { toolsToldTo } from "./otel-pipecat.ts";

type Kind = "requests" | "answers" | "words";

/**
 * What a step says about the call: one try at a model request, an answer that came another way (a speech-to-speech model,
 * or an agent's own code in place of the model), or words of the caller.
 */
function kindOf(scope: string, span: Span): Kind | undefined {
  const has = (key: string) => span.attributes?.some((item) => item.key === key && item.value?.stringValue);
  if (scope === "pipecat") {
    if (span.name === "llm") return "requests";
    if (span.name === "llm_response") return "answers";
    return span.name === "stt" && has("transcript") ? "words" : undefined;
  }
  if (scope !== "livekit-agents") return undefined;
  if (span.name === "llm_request_run") return "requests";
  // A node whose model failed ends like any other, but only one that answered has text or a time to the first word.
  if (span.name === "llm_node") return OWN_ANSWER.some(has) || span.attributes?.some(({ key }) => key === "lk.response.ttft") ? "answers" : undefined;
  if (span.name === "realtime_inference") return "answers";
  return span.name === "user_turn" && !isSilentTurn(span) ? "words" : undefined;
}

/** The operation name is there when no LiveKit model ran inside the node. */
const OWN_ANSWER = ["gen_ai.operation.name", "lk.pii.response.text", "lk.response.text"];
const VOICE_SCOPES = new Set<unknown>(["pipecat", "pipecat.turn", "livekit-agents"]);
const ERROR_STATUS = 2;

type Span = Parameters<typeof toolsToldTo>[0];
type ResourceSpans = { scopeSpans?: { scope?: { name?: string }; spans?: Span[] }[] };
/**
 * `tools` has the request that first reported each tool call, and `asked` is set after the first request. `answered` and
 * `failed` are when the latest answer and the latest failed model request started, and `words` when the caller spoke
 * after that answer.
 */
type State = { tools: Record<string, string>; asked?: boolean; answered?: number; failed?: number; words: number[] };
type Steps = Record<Kind, Span[]>;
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
function withSteps(known: State | undefined, { requests, answers, words }: Steps): State {
  const state: State = { ...known, tools: { ...known?.tools }, words: [...(known?.words ?? []), ...words.map(startOf)] };
  for (const span of requests) {
    // A model has to ask for a tool first, so what the first request already holds comes from before this call.
    const owner = state.asked ? span.spanId : "";
    state.asked = true;
    for (const { id } of toolsToldTo(span)) state.tools[id] ??= owner;
    const outcome = span.status?.code === ERROR_STATUS ? "failed" : "answered";
    state[outcome] = later(state[outcome], startOf(span));
  }
  for (const span of answers) if (span.status?.code !== ERROR_STATUS) state.answered = later(state.answered, startOf(span));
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
    if (!VOICE_SCOPES.has(scope?.name)) continue;
    for (const span of spans ?? []) {
      const kind = kindOf(scope?.name ?? "", span);
      // The step that ends a call needs what is known of it. LiveKit Cloud puts a step only LiveKit gets around that one.
      if (!kind && span.parentSpanId && span.name !== "agent_session") continue;
      const steps = traces.get(span.traceId) ?? { requests: [], answers: [], words: [] };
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
