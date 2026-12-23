import { createHash } from "node:crypto";
import type { CallMemory } from "./otel-call-memory.ts";

/** Pipecat names its model, speech and voice steps "pipecat", and the call and its turns "pipecat.turn". */
const PIPECAT_SCOPES = new Set(["pipecat", "pipecat.turn"]);

const ERROR_STATUS = 2;
/** The result Pipecat gives the model when a tool raised. The error itself is only in the agent's own log. */
const toolRaised = (name: string) => `The function \`${name}\` failed and returned no result.`;
/** What stands in for a result while the tool still runs. */
const UNFINISHED = "IN_PROGRESS";

type Value = { stringValue?: string; intValue?: string | number; doubleValue?: number; boolValue?: boolean };
type Attribute = { key: string; value: Value };
type Span = {
  traceId: string; spanId: string; parentSpanId?: string; name: string; kind: number;
  startTimeUnixNano?: string | number; endTimeUnixNano?: string | number; attributes?: Attribute[];
  events?: { name: string; attributes?: Attribute[] }[]; status?: { code?: number; message?: string };
};
type ResourceSpans<S> = { resource?: { attributes?: Attribute[] }; scopeSpans?: { scope?: { name?: string }; spans?: S[] }[] };
type Json = Record<string, unknown>;
type ToolCall = { id: string; name: string; input: string; output?: string };

const valueOf = (attributes: Attribute[] | undefined, key: string) => attributes?.find((attribute) => attribute.key === key)?.value;
const textOf = (span: Span, key: string) => valueOf(span.attributes, key)?.stringValue ?? "";
const attribute = (key: string, stringValue: string): Attribute => ({ key, value: { stringValue } });
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const asText = (value: unknown) => (typeof value === "string" ? value : value === undefined ? "" : JSON.stringify(value));

/**
 * Reads the messages of a model request. Pipecat reports them in the format of the provider: OpenAI, Anthropic, Gemini
 * or Bedrock. Tool results come back with the call they answer.
 */
function readMessages(json: string): { messages: { role: string; content: string }[]; tools: ToolCall[] } | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return undefined;
  }
  if (!Array.isArray(parsed) || !parsed.every(isObject)) return undefined;
  const tools = new Map<string, ToolCall>();
  const called = (id: unknown, name: unknown, input: unknown) => {
    const call = { id: asText(id), name: asText(name), input: asText(input) };
    tools.set(call.id, call);
    return `${call.name}(${call.input})`;
  };
  const answered = (id: unknown, output: unknown) => {
    const call = tools.get(asText(id));
    if (call) call.output = asText(output);
    return asText(output);
  };
  const messages = parsed.map((message) => {
    let role = asText(message.role) || "user";
    const texts: string[] = [];
    if (role === "tool") texts.push(answered(message.tool_call_id, message.content));
    else if (typeof message.content === "string") texts.push(message.content);
    const parts = Array.isArray(message.content) && role !== "tool" ? message.content : Array.isArray(message.parts) ? message.parts : [];
    for (const part of parts.filter(isObject)) {
      const use = part.type === "tool_use" ? part : part.toolUse ?? part.function_call;
      const result = part.type === "tool_result" ? part : part.toolResult ?? part.function_response;
      if (isObject(use)) texts.push(called(use.id ?? use.toolUseId, use.name, use.input ?? use.args));
      else if (isObject(result)) {
        role = "tool";
        texts.push(answered(result.id ?? result.tool_use_id ?? result.toolUseId, result.content ?? result.response));
      } else if (typeof part.text === "string") texts.push(part.text);
    }
    for (const call of Array.isArray(message.tool_calls) ? message.tool_calls.filter(isObject) : []) {
      if (isObject(call.function)) texts.push(called(call.id, call.function.name, call.function.arguments));
    }
    return { role, content: texts.filter(Boolean).join("\n") };
  });
  return { messages: messages.filter((message) => message.content), tools: [...tools.values()] };
}

/** What the agent did in a turn, as far as Pipecat says it on the turn itself. */
function turnSummary(span: Span): string {
  const seconds = valueOf(span.attributes, "turn.user_bot_latency_seconds")?.doubleValue;
  return [
    seconds === undefined ? "" : `The agent answered after ${seconds.toFixed(1)} s.`,
    // A turn that was still open when the call ended is marked as interrupted too.
    valueOf(span.attributes, "turn.was_interrupted")?.boolValue && !valueOf(span.attributes, "turn.ended_by_conversation_end")?.boolValue ? "The turn was interrupted." : "",
  ].filter(Boolean).join(" ");
}

/** Attributes whose text moves to the step's input or output, so it is not stored a second time in its metadata. */
const MOVED: Record<string, string[]> = { stt: ["transcript"], tts: ["text"], llm: ["input", "output"], llm_response: ["input", "output"] };

/** Rewrites what only Pipecat's own names say into attributes every OpenTelemetry step is read by. */
function inCommonTerms<S extends Span>(span: S, service: string): S {
  const moved = MOVED[span.name] ?? [];
  const isSpeech = span.name === "stt" || span.name === "tts";
  const attributes = (span.attributes ?? []).filter(({ key, value }) => !(moved.includes(key) && value?.stringValue)).flatMap((item) => {
    // The speech model writes no answer, so it is not the model of that step.
    if (isSpeech && item.key === "gen_ai.request.model") return [{ ...item, key: "pipecat.speech_model" }];
    if (item.key === "metrics.ttfb" && !isSpeech) return [{ key: "ai.ttft_ms", value: { doubleValue: Math.round(Number(item.value?.doubleValue ?? 0) * 1000) } }];
    if (item.key === "conversation.id") return [{ ...item, key: "gen_ai.conversation.id" }];
    return [item];
  });
  const add = (key: string, value: string) => value && attributes.push(attribute(key, value));
  if (isSpeech) add("input.value", textOf(span, moved[0]));
  else if (moved.length > 0) {
    const messages = readMessages(textOf(span, "input"))?.messages;
    add("input.value", messages?.length === 1 ? messages[0].content : messages?.length ? JSON.stringify(messages) : textOf(span, "input"));
    add("output.value", textOf(span, "output"));
  }
  if (isSpeech || span.name === "turn") add("ai.span.type", "internal");
  if (span.name === "turn") {
    add("uncoil.trace.name", `turn ${valueOf(span.attributes, "turn.number")?.intValue ?? ""}`.trim());
    add("output.value", turnSummary(span));
  }
  // The run is named after the service, so several agents do not all read "conversation".
  if (span.name === "conversation" && service && service !== "pipecat" && !service.startsWith("unknown_service")) add("uncoil.trace.name", service);
  return { ...span, attributes };
}

/**
 * Pipecat reports no step for a tool. The next model request holds the call and its result, so the step is made from
 * those, right before that request. How long the tool took is not known.
 */
function toolStep(request: Span, { id, name, input, output = "" }: ToolCall): Span {
  const raised = output.includes(toolRaised(name));
  const start = /^\d+$/.test(String(request.startTimeUnixNano)) ? String(BigInt(request.startTimeUnixNano!) - BigInt(1_000_000)) : request.startTimeUnixNano;
  return {
    traceId: request.traceId, parentSpanId: request.parentSpanId, name, kind: 1,
    spanId: createHash("sha256").update(`${request.traceId}:${id}`).digest("hex").slice(0, 16),
    startTimeUnixNano: start, endTimeUnixNano: start,
    attributes: [attribute("ai.span.type", "tool_call"), attribute("gen_ai.tool.name", name), attribute("input.value", input), attribute("output.value", output)],
    ...(raised && {
      status: { code: ERROR_STATUS, message: toolRaised(name) },
      events: [{ name: "exception", attributes: [attribute("exception.type", "tool_error"), attribute("exception.message", toolRaised(name))] }],
    }),
  };
}

const isPipecat = (scope?: { name?: string }) => PIPECAT_SCOPES.has(scope?.name ?? "");

/** The traces of this export that hold steps of a Pipecat call. */
export const pipecatTraces = (resourceSpans: ResourceSpans<Span>[]) =>
  new Set(resourceSpans.flatMap((resource) => resource.scopeSpans ?? []).filter(({ scope }) => isPipecat(scope)).flatMap(({ spans }) => spans ?? []).map((span) => span.traceId));

/** The finished tool calls a model request of Pipecat was told about, from the whole call so far. */
export const toolsToldTo = (span: Span): ToolCall[] =>
  span.name === "llm" ? (readMessages(textOf(span, "input"))?.tools ?? []).filter(({ id, output }) => id && output !== undefined && output !== UNFINISHED) : [];

/** Makes the steps of a Pipecat call readable: what was said, what the model was asked, and the tools it used. */
export function readPipecatCalls<S extends Span, T extends ResourceSpans<S>>(resourceSpans: T[], memory: CallMemory): T[] {
  return resourceSpans.map((resource) => {
    if (!resource.scopeSpans?.some(({ scope }) => isPipecat(scope))) return resource;
    const service = valueOf(resource.resource?.attributes, "service.name")?.stringValue ?? "";
    return {
      ...resource,
      scopeSpans: resource.scopeSpans.map((scope) => !isPipecat(scope.scope) ? scope : {
        ...scope,
        spans: scope.spans?.flatMap((span) => [
          ...toolsToldTo(span).filter(({ id }) => memory.toolOwner(span.traceId, id) === span.spanId).map((tool) => toolStep(span, tool) as S),
          inCommonTerms(span, service),
        ]),
      }),
    };
  });
}
