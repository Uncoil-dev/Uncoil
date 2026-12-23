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

const valueOf = (span: Span, key: string) => span.attributes?.find((attribute) => attribute.key === key)?.value;
const attribute = (key: string, stringValue: string): Attribute => ({ key, value: { stringValue } });

/**
 * LiveKit asks the model while the caller may still be talking, and drops the request when they go on or hang up. It
 * then has no reply and no tokens. Without a word about that it would read as a model that answered with nothing.
 */
function wasDropped(span: Span) {
  if (span.name !== "llm_request" || failed(span)) return false;
  const tokens = ["gen_ai.usage.input_tokens", "gen_ai.usage.output_tokens"].some((key) => Number(valueOf(span, key)?.intValue ?? 0) > 0);
  const reasons = valueOf(span, "gen_ai.response.finish_reasons")?.arrayValue?.values ?? [];
  const replied = Boolean(valueOf(span, "gen_ai.output.messages")?.stringValue) || span.events?.some((event) => event.name === "gen_ai.choice");
  return !tokens && !replied && reasons.every((reason) => reason.stringValue === "error");
}

/** Rewrites what only LiveKit's own names say into attributes every OpenTelemetry step is read by. */
function inCommonTerms<S extends Span>(span: S): S {
  if (!wasDropped(span)) return span;
  return { ...span, attributes: [...(span.attributes ?? []), attribute("output.value", "No reply: LiveKit dropped this request before the model answered.")] };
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
 * Takes out the steps of a LiveKit voice call that repeat another step or hold nothing, and the separate trace LiveKit
 * sends when a finished call's job shuts down, which would otherwise be an empty run after every call. Failed steps
 * always stay. What sat inside a step that is taken out moves up to the step around it. The steps that stay are
 * rewritten into common terms.
 */
export function readLiveKitCalls<S extends Span, T extends ResourceSpans<S>>(resourceSpans: T[]): T[] {
  const spans = liveKitSpans(resourceSpans);
  if (spans.length === 0) return resourceSpans;
  const scopes = resourceSpans.flatMap((resource) => resource.scopeSpans ?? []);

  const requestsIn = new Set(spans.flatMap(({ traceId, parentSpanId, name }) =>
    parentSpanId && !ATTEMPTS.has(name) ? [`${keyOf(traceId, parentSpanId)}:${name.slice(0, 4)}`] : []));
  // Work done while the job shuts down, such as a summary of the call, keeps that trace.
  const holdsWork = (span: Span, scope?: string) => failed(span) || scope !== LIVEKIT_SCOPE || span.attributes?.some(({ key }) => key.startsWith("gen_ai.operation") || key === "gen_ai.request.model");
  const working = new Set(scopes.flatMap(({ scope, spans = [] }) => spans.filter((span) => holdsWork(span, scope?.name)).map((span) => span.traceId)));
  const repeats = (span: Span) => {
    // The first step of a trace ends its run, so it always stays.
    if (failed(span) || !span.parentSpanId) return false;
    if (ATTEMPTS.has(span.name) || span.name === "start_agent_activity" || isSilentTurn(span)) return true;
    const request = NODES.get(span.name);
    return request !== undefined && requestsIn.has(`${keyOf(span.traceId, span.spanId)}:${request}`);
  };
  const shutdowns = new Set(spans.filter((span) => span.name === "job_shutdown" && !span.parentSpanId && !working.has(span.traceId)).map((span) => span.traceId));
  const removed = new Map(spans.filter(repeats).map((span) => [keyOf(span.traceId, span.spanId), span.parentSpanId]));

  const keptParent = (span: S) => {
    let parent = span.parentSpanId;
    for (let steps = removed.size; steps > 0 && parent && removed.has(keyOf(span.traceId, parent)); steps--) parent = removed.get(keyOf(span.traceId, parent));
    return parent;
  };
  return resourceSpans.map((resource) => ({
    ...resource,
    scopeSpans: resource.scopeSpans?.map((scope) => ({
      ...scope,
      spans: scope.spans
        ?.filter((span) => !shutdowns.has(span.traceId) && !removed.has(keyOf(span.traceId, span.spanId)))
        .map((span) => ({ ...(scope.scope?.name === LIVEKIT_SCOPE ? inCommonTerms(span) : span), parentSpanId: keptParent(span) })),
    })),
  }));
}
