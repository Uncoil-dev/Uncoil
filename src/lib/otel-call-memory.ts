import { createHash } from "node:crypto";
import { isSilentTurn } from "./otel-livekit.ts";
import { cameBackEmpty, toolsToldTo } from "./otel-pipecat.ts";

type Kind = "requests" | "answers" | "words" | "spoken" | "turns";

/**
 * What a step says about the call: one try at a model request, an answer that came another way (a speech-to-speech model,
 * or an agent's own code in place of the model), words of the caller, text the agent spoke, or a turn.
 */
function kindOf(scope: string, span: Span): Kind | undefined {
  const has = (key: string) => span.attributes?.some((item) => item.key === key && item.value?.stringValue);
  if (scope === "pipecat") {
    if (span.name === "llm") return "requests";
    if (span.name === "llm_response") return "answers";
    if (span.name === "tts") return has("text") ? "spoken" : undefined;
    return span.name === "stt" && has("transcript") ? "words" : undefined;
  }
  if (scope === "pipecat.turn") return span.name === "turn" ? "turns" : undefined;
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
 * after that answer. `empty` is the latest request that came back with nothing. `spoke` is when the agent last spoke, and
 * `turnEnd` when the last turn ended.
 */
type State = { tools: Record<string, string>; asked?: boolean; answered?: number; failed?: number; words: number[]; empty?: { at: number; end: number }; spoke?: number; turnEnd?: number };
type Steps = Record<Kind, Span[]>;
const MAX_WORDS = 200;
/** Tool calls remembered per call. Later ones get no step of their own. */
const MAX_TOOLS = 1000;
/** Ids come from outside and are kept in Redis, so a long one is replaced by its hash. */
const short = (id: unknown) => { const text = String(id); return text.length <= 64 ? text : createHash("sha256").update(text).digest("hex"); };
/**
 * In nanoseconds. A request that was open when the caller hung up ends together with the turn, one the model refused ends
 * before it. The call itself can end much later, once the agent has saved its notes.
 */
const LEFT_WAITING = 5e8;
/** In nanoseconds. A short goodbye cancels the request too, and the call can end before its words are written down. */
const TIME_FOR_A_GOODBYE = 4e9;

export type CallMemory = {
  /** Whether this request was the first to report the tool call. */
  isToolOwner: (span: Pick<Span, "traceId" | "spanId">, toolCallId: string) => boolean;
  /** Why nobody answered what the caller said last. Undefined when somebody did. */
  unanswered: (traceId: string) => string | undefined;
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
const endOf = (span: Span) => Number(span.endTimeUnixNano ?? 0) || 0;
const later = (a: number | undefined, b: number) => Math.max(a ?? b, b);

/** Adds the steps of one export to what earlier exports of the call left behind. The same export again changes nothing. */
function withSteps(before: State | undefined, { requests, answers, words, spoken, turns }: Steps): State {
  const state: State = { ...before, tools: { ...before?.tools }, words: [...(before?.words ?? []), ...words.map(startOf)] };
  let known = Object.keys(state.tools).length;
  for (const span of requests) {
    // A model has to ask for a tool first, so what the first request already holds comes from before this call.
    const owner = state.asked ? short(span.spanId) : "";
    state.asked = true;
    for (const id of toolsToldTo(span).map((tool) => short(tool.id))) {
      if (id in state.tools || known >= MAX_TOOLS) continue;
      state.tools[id] = owner;
      known++;
    }
    if (cameBackEmpty(span)) {
      if (startOf(span) >= (state.empty?.at ?? 0)) state.empty = { at: startOf(span), end: endOf(span) };
      continue;
    }
    const outcome = span.status?.code === ERROR_STATUS ? "failed" : "answered";
    state[outcome] = later(state[outcome], startOf(span));
  }
  for (const span of answers) if (span.status?.code !== ERROR_STATUS) state.answered = later(state.answered, startOf(span));
  for (const span of spoken) state.spoke = later(state.spoke, startOf(span));
  for (const span of turns) state.turnEnd = later(state.turnEnd, endOf(span));
  state.words = [...new Set(state.words)].filter((at) => at > (state.answered ?? -1)).sort((a, b) => a - b).slice(0, MAX_WORDS);
  return state;
}

/**
 * A failed request alone doesn't mean silence: LiveKit keeps testing a broken model while its backup answers, and some
 * agents ask a second model on the side. So the caller must have spoken after the last request that worked.
 */
function unanswered({ answered, failed, words, empty, spoke, turnEnd }: State): string | undefined {
  const leftOpen = (at: number) => answered === undefined || (words.length > 0 && words[0] <= at);
  if (failed !== undefined && leftOpen(failed)) return "The call ended on a failed model request.";
  // Someone who talks on cancels the request, and it ends just as empty. So nothing may have been said after it.
  const wasLast = empty && !words.some((at) => at > empty.at) && (spoke ?? 0) <= empty.at;
  // An agent that greeted someone who never spoke owes no answer.
  const wasOwed = words.length > 0 || spoke === undefined;
  const wasWaitedFor = empty && turnEnd !== undefined && turnEnd - empty.end >= LEFT_WAITING && turnEnd - empty.at >= TIME_FOR_A_GOODBYE;
  return wasLast && wasOwed && wasWaitedFor && leftOpen(empty.at) ? "The call ended on a model request that brought no answer." : undefined;
}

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
      const steps = traces.get(span.traceId) ?? { requests: [], answers: [], words: [], spoken: [], turns: [] };
      traces.set(span.traceId, steps);
      if (kind) steps[kind].push(span);
    }
  }
  const states = new Map<string, State>();
  await Promise.all([...traces].map(async ([traceId, steps]) => {
    steps.requests.sort((a, b) => startOf(a) - startOf(b));
    states.set(traceId, withSteps(undefined, steps));
    await update(short(traceId), (stored) => {
      const next = withSteps(parse(stored), steps);
      states.set(traceId, next);
      return JSON.stringify(next);
    }).catch((error) => console.error("A voice call was only read inside this export:", error));
  }));
  return {
    isToolOwner: ({ traceId, spanId }, id) => states.get(traceId)?.tools[short(id)] === short(spanId),
    unanswered: (traceId) => {
      const state = states.get(traceId);
      return state && unanswered(state);
    },
  };
}

/** Fails the step that ends a call nobody answered at the end. Pipecat and LiveKit end such a call like any other. */
export function failUnanswered<S extends Span, T extends { scopeSpans?: { scope?: { name?: string }; spans?: S[] }[] }>(resourceSpans: T[], memory: CallMemory): T[] {
  const read = (span: S): S => {
    const reason = span.parentSpanId || span.status?.code === ERROR_STATUS ? undefined : memory.unanswered(span.traceId);
    if (!reason) return span;
    const exception = { name: "exception", attributes: [{ key: "exception.type", value: { stringValue: "no_answer" } }] };
    return { ...span, status: { code: ERROR_STATUS, message: reason }, events: [...(Array.isArray(span.events) ? span.events : []), exception] };
  };
  return resourceSpans.map((resource) => ({ ...resource, scopeSpans: resource.scopeSpans?.map((scope) => ({ ...scope, spans: scope.spans?.map(read) })) }));
}
