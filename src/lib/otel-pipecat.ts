import { createHash } from "node:crypto";
import type { CallMemory } from "./otel-call-memory.ts";

/** Pipecat names its model, speech and voice steps "pipecat", and the call and its turns "pipecat.turn". */
const PIPECAT_SCOPES = new Set(["pipecat", "pipecat.turn"]);

const ERROR_STATUS = 2;
/** The result Pipecat gives the model when a tool raised. The error itself is only in the agent's own log. */
const toolRaised = (name: string) => `The function \`${name}\` failed and returned no result.`;
/** What stands in for a result while the tool still runs. */
const UNFINISHED = "IN_PROGRESS";
/** Every request repeats the tools of the whole call, and only new ones become steps. */
const MAX_TOOLS = 100;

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

/** What a developer can set to name a call's session or its run. Pipecat's own call id is random unless they pass one. */
const SESSION_KEYS = ["session.id", "ai.session.id", "gen_ai.conversation.id"];
const RUN_NAME_KEYS = ["uncoil.trace.name", "ai.trace.name"];

const valueOf = (attributes: Attribute[] | undefined, key: string) => attributes?.find((attribute) => attribute.key === key)?.value;
const textOf = (span: Span, key: string) => valueOf(span.attributes, key)?.stringValue ?? "";
const attribute = (key: string, stringValue: string): Attribute => ({ key, value: { stringValue } });
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const isObjectList = (value: unknown): value is Json[] => Array.isArray(value) && value.every(isObject);
const asText = (value: unknown) => (typeof value === "string" ? value : value === undefined ? "" : JSON.stringify(value));

/** A tool's own result. Gemini wants it inside `{ value }` and Bedrock in a list of parts. */
function resultText(result: unknown): string {
  if (isObject(result) && Object.keys(result).length === 1 && "value" in result) return asText(result.value);
  if (isObjectList(result) && result.length > 0) return result.map((part) => asText(part.text ?? part.json ?? part)).join("\n");
  return asText(result);
}

/** What Pipecat writes for a tool that runs beside the conversation: first that it runs, later its result. */
function backgroundTool(text: string): { tool_call_id?: unknown; status?: unknown; result?: unknown } | undefined {
  if (!text.startsWith("{") || !text.includes('"async_tool"')) return undefined;
  const payload: unknown = JSON.parse(text);
  return isObject(payload) && payload.type === "async_tool" ? payload : undefined;
}

type Conversation = { messages: { role: string; content: string }[]; tools: ToolCall[] };

/** The messages of a model request, or undefined when they are in a format this does not know. */
function readMessages(json: string): Conversation | undefined {
  try {
    return readKnownMessages(JSON.parse(json));
  } catch {
    return undefined;
  }
}

/**
 * Pipecat reports messages in the format of the provider: OpenAI, Anthropic, Gemini or Bedrock. Tool results come back
 * with the call they answer.
 */
function readKnownMessages(parsed: unknown): Conversation | undefined {
  if (!isObjectList(parsed) || !parsed.every((message) => typeof message.role === "string")) return undefined;
  const tools = new Map<string, ToolCall>();
  const called = (id: unknown, name: unknown, input: unknown) => {
    const call = { id: asText(id), name: asText(name), input: asText(input) };
    tools.set(call.id, call);
    return `${call.name}(${call.input})`;
  };
  const answered = (id: unknown, result: unknown): string => {
    const output = resultText(result);
    const background = backgroundTool(output);
    if (background) return background.status === "finished" ? answered(background.tool_call_id, background.result) : UNFINISHED;
    const call = tools.get(asText(id));
    if (call && output !== UNFINISHED) call.output = output;
    return output;
  };
  const messages = parsed.map((message) => {
    let role = asText(message.role);
    const texts: string[] = [];
    const say = (text: string) => {
      const background = backgroundTool(text);
      if (background) role = "tool";
      texts.push(background ? answered(background.tool_call_id, text) : text);
    };
    if (role === "tool") texts.push(answered(message.tool_call_id, message.content));
    else if (typeof message.content === "string") say(message.content);
    const parts = Array.isArray(message.content) && role !== "tool" ? message.content : Array.isArray(message.parts) ? message.parts : [];
    for (const part of parts.filter(isObject)) {
      const use = part.type === "tool_use" ? part : part.toolUse ?? part.function_call;
      const result = part.type === "tool_result" ? part : part.toolResult ?? part.function_response;
      if (isObject(use)) texts.push(called(use.id ?? use.toolUseId, use.name, use.input ?? use.args));
      else if (isObject(result)) {
        role = "tool";
        texts.push(answered(result.id ?? result.tool_use_id ?? result.toolUseId, result.content ?? result.response));
      } else if (typeof part.text === "string") say(part.text);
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
  const seconds = Number(valueOf(span.attributes, "turn.user_bot_latency_seconds")?.doubleValue ?? NaN);
  return [
    !Number.isFinite(seconds) ? "" : `The agent answered after ${seconds.toFixed(1)} s.`,
    // Pipecat marks a turn that was still open when the call ended as interrupted too.
    valueOf(span.attributes, "turn.was_interrupted")?.boolValue ? "The turn was cut short by the caller or by the end of the call." : "",
  ].filter(Boolean).join(" ");
}

/** Attributes whose text moves to the step's input or output, so it is not stored a second time in its metadata. */
const MOVED: Record<string, string[]> = { stt: ["transcript"], tts: ["text"], llm: ["input", "output"], llm_response: ["input", "output"] };

/** Rewrites what only Pipecat's own names say into attributes every OpenTelemetry step is read by. */
function inCommonTerms<S extends Span>(span: S, resource: Attribute[] | undefined): S {
  const service = valueOf(resource, "service.name")?.stringValue ?? "";
  const moved = MOVED[span.name] ?? [];
  const isSpeech = span.name === "stt" || span.name === "tts";
  const attributes = (span.attributes ?? []).filter(({ key, value }) => !(moved.includes(key) && value?.stringValue)).flatMap((item) => {
    // The speech model writes no answer, so it is not the model of that step.
    if (isSpeech && item.key === "gen_ai.request.model") return [{ ...item, key: "pipecat.speech_model" }];
    if (item.key === "metrics.ttfb" && !isSpeech) return [{ key: "ai.ttft_ms", value: { doubleValue: Math.round(Number(item.value?.doubleValue ?? 0) * 1000) } }];
    if (item.key === "conversation.id" && span.name === "conversation" && !valueOf(resource, "session.id") && !SESSION_KEYS.some((key) => valueOf(span.attributes, key))) return [{ ...item, key: "session.id" }];
    return [item];
  });
  const add = (key: string, value: string) => value && attributes.push(attribute(key, value));
  if (isSpeech) add("input.value", textOf(span, moved[0]));
  else if (moved.length > 0) {
    const messages = readMessages(textOf(span, "input"))?.messages;
    add("input.value", messages?.length === 1 ? messages[0].content : messages?.length ? JSON.stringify(messages) : textOf(span, "input"));
    add("output.value", cameBackEmpty(span) ? "No answer: the request ended without text or tokens." : textOf(span, "output"));
  }
  if (isSpeech || span.name === "turn") add("ai.span.type", "internal");
  if (span.name === "turn") {
    add("uncoil.trace.name", `turn ${valueOf(span.attributes, "turn.number")?.intValue ?? ""}`.trim());
    add("output.value", turnSummary(span));
  }
  // The run is named after the service, so several agents do not all read "conversation".
  if (span.name === "conversation" && !RUN_NAME_KEYS.some((key) => textOf(span, key)) && service && service !== "pipecat" && !service.startsWith("unknown_service")) add("uncoil.trace.name", service);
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

/** Pipecat's services for these only log a failed request. Every answer of these models comes with a token count. */
const HIDES_FAILURES = new Set(["anthropic", "gcp.gemini", "gcp.vertex_ai", "aws.bedrock"]);

/** True when a model request ended without text and without tokens: it failed, or it was cancelled before the model answered. */
export const cameBackEmpty = (span: Span): boolean =>
  span.name === "llm" && span.status?.code !== ERROR_STATUS && !textOf(span, "output")
  && HIDES_FAILURES.has(textOf(span, "gen_ai.provider.name") || textOf(span, "gen_ai.system"))
  && !["gen_ai.usage.input_tokens", "gen_ai.usage.output_tokens"].some((key) => Number(valueOf(span.attributes, key)?.intValue ?? 0) > 0);

/** The newest finished tool calls a model request of Pipecat was told about. */
export const toolsToldTo = (span: Span): ToolCall[] =>
  span.name === "llm" ? (readMessages(textOf(span, "input"))?.tools ?? []).filter(({ id, output }) => id && output !== undefined).slice(-MAX_TOOLS) : [];

/** Makes the steps of a Pipecat call readable: what was said, what the model was asked, and the tools it used. `room` is how many tool steps may be added. */
export function readPipecatCalls<S extends Span, T extends ResourceSpans<S>>(resourceSpans: T[], memory: CallMemory, room: number): T[] {
  let left = Math.max(0, room);
  const toolSteps = (span: S) => {
    const steps = toolsToldTo(span).filter(({ id }) => memory.isToolOwner(span, id)).slice(0, left).map((tool) => toolStep(span, tool) as S);
    left -= steps.length;
    return steps;
  };
  return resourceSpans.map((resource) => {
    if (!resource.scopeSpans?.some(({ scope }) => isPipecat(scope))) return resource;
    return {
      ...resource,
      scopeSpans: resource.scopeSpans.map((scope) => !isPipecat(scope.scope) ? scope : {
        ...scope,
        spans: scope.spans?.flatMap((span) => [
          ...toolSteps(span),
          inCommonTerms(span, resource.resource?.attributes),
        ]),
      }),
    };
  });
}
