/** The tracer name of LiveKit Agents, the same in Python and Node. */
const LIVEKIT_SCOPE = "livekit-agents";

const ERROR_STATUS = 2;

/**
 * Steps LiveKit reports around a request it also reports by itself: the request step has the text, tokens and timing.
 * A node is only a repeat when it holds such a request. An agent can replace the node with its own code, and then the
 * node is the only record of the call.
 */
const ATTEMPTS = new Set(["llm_request_run", "tts_request_run"]);
const NODES = new Map([["llm_node", "llm_"], ["tts_node", "tts_"]]);

type Value = { stringValue?: string; intValue?: string | number; doubleValue?: number; boolValue?: boolean; arrayValue?: { values?: Value[] } };
type Attribute = { key: string; value: Value };
type Span = {
  traceId: string; spanId: string; parentSpanId?: string; name: string; attributes?: Attribute[];
  events?: { name: string; attributes?: Attribute[] }[]; status?: { code?: number; message?: string };
};
type ResourceSpans<S extends Span> = { scopeSpans?: { scope?: { name?: string }; spans?: S[] }[] };

const failed = (span: Span) => span.status?.code === ERROR_STATUS;
const keyOf = (traceId: string, spanId: string) => `${traceId}:${spanId}`;

/** Exports come from outside, so a list can be anything. */
const listOf = <T>(value: T[] | undefined): T[] => (Array.isArray(value) ? value : []);
const valueOf = (span: Span, key: string) => span.attributes?.find((attribute) => attribute.key === key)?.value;
const attribute = (key: string, stringValue: string): Attribute => ({ key, value: { stringValue } });

/**
 * LiveKit asks the model while the caller may still be talking, and drops the request when they go on or hang up. It
 * then has no reply and no tokens. Without a word about that it would read as a model that answered with nothing.
 */
function wasDropped(span: Span, cutOff: Set<string>) {
  if (span.name !== "llm_request" || failed(span)) return false;
  const tokens = ["gen_ai.usage.input_tokens", "gen_ai.usage.output_tokens"].some((key) => Number(valueOf(span, key)?.intValue ?? 0) > 0);
  const reasons = listOf(valueOf(span, "gen_ai.response.finish_reasons")?.arrayValue?.values);
  const replied = Boolean(valueOf(span, "gen_ai.output.messages")?.stringValue) || listOf(span.events).some((event) => event.name === "gen_ai.choice");
  if (tokens || replied) return false;
  // Dropped before the first word, Python gives no reason either. A model that really sent nothing looks the same, but
  // its node ran to the end, and that caller did hear silence.
  return reasons.length > 0 ? reasons.every((reason) => reason?.stringValue === "error") : cutOff.has(keyOf(span.traceId, span.parentSpanId ?? ""));
}

/** Rewrites what only LiveKit's own names say into attributes every OpenTelemetry step is read by. */
function inCommonTerms<S extends Span>(span: S, cutOff: Set<string>): S {
  if (!wasDropped(span, cutOff)) return span;
  // It holds no answer, so it is not a model call either. The run's last answer is then still the one the caller heard.
  const attributes = (span.attributes ?? []).map((item) => (item?.key === "gen_ai.request.model" ? { ...item, key: "lk.request_model" } : item));
  return { ...span, attributes: [...attributes, attribute("ai.span.type", "internal"), attribute("output.value", "No reply: LiveKit dropped this request before the model answered.")] };
}

/** A turn LiveKit opened for a sound that held no words. With the words left out on purpose, the speech events still say how long they were. */
function isSilentTurn(span: Span) {
  if (span.name !== "user_turn") return false;
  const text = (key: string) => valueOf(span, key)?.stringValue;
  if (text("lk.pii.user_transcript") || text("lk.user_transcript")) return false;
  return !/"transcript_length":\s*[1-9]/.test(text("lk.stt.events") ?? "");
}

const liveKitSpans = <S extends Span>(resourceSpans: ResourceSpans<S>[]) =>
  resourceSpans.flatMap((resource) => resource.scopeSpans ?? []).filter(({ scope }) => scope?.name === LIVEKIT_SCOPE).flatMap((scope) => scope.spans ?? []);

/** The traces of this export that hold steps of a LiveKit voice call. */
export const liveKitTraces = (resourceSpans: ResourceSpans<Span>[]) => new Set(liveKitSpans(resourceSpans).map((span) => span.traceId));

/**
 * The traces LiveKit sends when a finished call's job shuts down and nothing failed or was done in it. Each would be an
 * empty run after every call. Work such as a summary of the call can be in an earlier export, so the caller checks that.
 */
export function idleShutdowns(resourceSpans: ResourceSpans<Span>[]): Set<string> {
  const roots = liveKitSpans(resourceSpans).filter((span) => span.name === "job_shutdown" && !span.parentSpanId);
  if (roots.length === 0) return new Set();
  const busy = new Set(resourceSpans.flatMap((resource) => resource.scopeSpans ?? []).flatMap(({ scope, spans = [] }) => spans
    .filter((span) => failed(span) || scope?.name !== LIVEKIT_SCOPE || span.attributes?.some(({ key }) => key === "gen_ai.operation.name" || key === "gen_ai.request.model"))
    .map((span) => span.traceId)));
  return new Set(roots.map((span) => span.traceId).filter((traceId) => !busy.has(traceId)));
}

/**
 * Takes out the steps of a LiveKit voice call that repeat another step or hold nothing. Failed steps always stay. What
 * sat inside a step that is taken out moves up to the step around it.
 */
export function readLiveKitCalls<S extends Span, T extends ResourceSpans<S>>(resourceSpans: T[]): T[] {
  const spans = liveKitSpans(resourceSpans);
  if (spans.length === 0) return resourceSpans;

  const requestsIn = new Set(spans.flatMap(({ traceId, parentSpanId, name }) =>
    parentSpanId && !ATTEMPTS.has(name) ? [`${keyOf(traceId, parentSpanId)}:${String(name).slice(0, 4)}`] : []));
  const repeats = (span: Span) => {
    // The first step of a trace ends its run, so it always stays.
    if (failed(span) || !span.parentSpanId) return false;
    if (ATTEMPTS.has(span.name) || span.name === "start_agent_activity" || isSilentTurn(span)) return true;
    const request = NODES.get(span.name);
    return request !== undefined && requestsIn.has(`${keyOf(span.traceId, span.spanId)}:${request}`);
  };
  const removed = new Set(spans.filter(repeats));
  // A model node notes its reply, even an empty one, only when it ran to the end.
  const cutOff = new Set(spans.filter((span) => span.name === "llm_node" && !valueOf(span, "lk.pii.response.text") && !valueOf(span, "lk.response.text"))
    .map((span) => keyOf(span.traceId, span.spanId)));
  for (const span of spans) {
    if (span.name === "llm_fallback_adapter" && cutOff.has(keyOf(span.traceId, span.parentSpanId ?? ""))) cutOff.add(keyOf(span.traceId, span.spanId));
  }
  const sent = new Set(resourceSpans.flatMap((resource) => resource.scopeSpans ?? []).flatMap((scope) => scope.spans ?? []).map((span) => keyOf(span.traceId, span.spanId)));
  // On LiveKit Cloud the job around the call is reported to LiveKit alone, so the call itself has to end its run.
  const isCall = (span: Span) => span.name === "agent_session" && !sent.has(keyOf(span.traceId, span.parentSpanId ?? ""));
  /** The step around each removed step, shortened as it is read so a long chain is walked once. */
  const around = new Map([...removed].map((span) => [keyOf(span.traceId, span.spanId), span.parentSpanId]));
  const keptParent = (span: S) => {
    const passed: string[] = [];
    let parent = span.parentSpanId;
    for (let key = keyOf(span.traceId, parent ?? ""); parent && around.has(key) && passed.length <= around.size; key = keyOf(span.traceId, parent ?? "")) {
      passed.push(key);
      parent = around.get(key);
    }
    for (const key of passed) around.set(key, parent);
    return parent;
  };
  return resourceSpans.map((resource) => ({
    ...resource,
    scopeSpans: resource.scopeSpans?.map((scope) => ({
      ...scope,
      spans: scope.spans?.filter((span) => !removed.has(span)).map((span) => ({
        ...(scope.scope?.name === LIVEKIT_SCOPE ? inCommonTerms(span, cutOff) : span),
        parentSpanId: scope.scope?.name === LIVEKIT_SCOPE && isCall(span) ? undefined : keptParent(span),
      })),
    })),
  }));
}
