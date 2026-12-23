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

/** LiveKit marks attributes that hold what people said with "pii". Versions before that used the same names without it. */
const textOf = (span: Span, name: string) => valueOf(span, `lk.pii.${name}`)?.stringValue || valueOf(span, `lk.${name}`)?.stringValue || "";

/** What was said, and by whom, on the steps that hold it only under LiveKit's own names. */
function wordsOf(span: Span): { input?: string; output?: string } {
  switch (span.name) {
    case "user_turn": return { input: textOf(span, "user_transcript") };
    case "agent_turn": return { input: textOf(span, "user_input") || textOf(span, "instructions"), output: textOf(span, "response.text") };
    case "llm_node": {
      const calls = textOf(span, "response.function_calls");
      return { input: textOf(span, "chat_ctx"), output: textOf(span, "response.text") || (calls === "[]" ? "" : calls) };
    }
    case "tts_request": return { input: textOf(span, "input_text") };
    case "function_tool": return { input: textOf(span, "function_tool.arguments"), output: textOf(span, "function_tool.output") };
    case "llm_request": return wasDropped(span) ? { output: "No reply: LiveKit dropped this request before the model answered." } : {};
    case "on_user_turn_completed":
      return span.events?.some((event) => event.name === "stop_response") ? { output: "No reply: on_user_turn_completed raised StopResponse." } : {};
    default: return {};
  }
}

/** Attributes whose text moves to the step's input or output, so it is not stored a second time in its metadata. */
const MOVED = /^lk\.(?:pii\.)?(?:user_transcript|user_input|instructions|response\.text|response\.function_calls|chat_ctx|input_text|function_tool\.(?:arguments|output))$/;
const SPEECH_STEPS = new Set(["user_turn", "tts_request"]);

/** Rewrites what only LiveKit's own names say into attributes every OpenTelemetry step is read by. */
function inCommonTerms<S extends Span>(span: S): S {
  const { input, output } = wordsOf(span);
  const moved = Boolean(input || output);
  const attributes = (span.attributes ?? []).filter(({ key }) => !(moved && MOVED.test(key))).map((item) => {
    // The speech model of a turn or a voice request writes no answer, so it is not the model of that step.
    if (SPEECH_STEPS.has(span.name) && item.key === "gen_ai.request.model") return { ...item, key: "lk.speech_model" };
    if (item.key === "gen_ai.response.time_to_first_chunk") return { key: "ai.ttft_ms", value: { doubleValue: Math.round(Number(item.value.doubleValue ?? item.value.intValue ?? 0) * 1000) } };
    // Seconds with sixteen decimals look like a phone number to redaction.
    if (item.value.doubleValue !== undefined) return { ...item, value: { doubleValue: Math.round(item.value.doubleValue * 1000) / 1000 } };
    return item;
  });
  if (input) attributes.push(attribute("input.value", input));
  if (output) attributes.push(attribute("output.value", output));
  if (span.name === "llm_node") attributes.push(attribute("ai.span.type", "llm_call"));
  if (SPEECH_STEPS.has(span.name) || span.name === "on_user_turn_completed" && output) attributes.push(attribute("ai.span.type", "internal"));
  // The run is named after the agent that took the call, so several agents do not all read "agent_session".
  const agent = span.parentSpanId ? "" : textOf(span, "agent_name");
  if (agent) attributes.push(attribute("uncoil.trace.name", agent));

  // A tool that raised is reported as a normal step with an error flag, because the call goes on.
  if (span.name !== "function_tool" || failed(span) || !valueOf(span, "lk.function_tool.is_error")?.boolValue) return { ...span, attributes };
  const exception = { name: "exception", attributes: [attribute("exception.type", "tool_error"), attribute("exception.message", output ?? "")] };
  return { ...span, attributes, status: { code: ERROR_STATUS, message: output }, events: [...(span.events ?? []), exception] };
}

/** A turn LiveKit opened for a sound that held no words. With the words left out on purpose, the speech events still say how long they were. */
function isSilentTurn(span: Span) {
  if (span.name !== "user_turn") return false;
  return !textOf(span, "user_transcript") && !/"transcript_length":\s*[1-9]/.test(valueOf(span, "lk.stt.events")?.stringValue ?? "");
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
