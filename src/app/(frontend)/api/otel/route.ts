import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { recordKeyUse } from "@/lib/api-key-last-used";
import { keyAccessError, pausedKeyResponse, tryAgainResponse } from "@/lib/api-key-auth";
import { withRequestId } from "@/lib/request-id";
import { after, type NextRequest } from "next/server";
import { reportHandledError } from "@/lib/crash-report";
import { MAX_SPANS_PER_WRITE, persistSpans, progressKeyOf, type SpanEvent } from "@/lib/span-pipeline";
import { queueFollowUp } from "@/lib/queue-follow-up";
import { api } from "convex/_generated/api";
import type { FunctionReturnType } from "convex/server";
import type { Id } from "convex/_generated/dataModel";

import { cacheTokensFrom, isOneModelCall, resolveCost, withCostSource } from "convex/modelPricing";
import { currentListPrices, withLivePrice } from "@/lib/live-prices";
import { getConvexClient } from "@/lib/convex";
import { getWrongRegionApiKeyResponse, hashApiKey, isUncoilApiKey } from "@/lib/api-keys";
import { DEFAULT_REDACTION_RULES, encodedLimit, redactErrorText, redactPayload, redactRecord } from "@/lib/redaction";
import { apiKeyProjectCache, cachedProjectForKey, noEvaluatorsCache } from "@/lib/ingest-cache";
import { planLimitResponse, recordRateLimitStrike, refundPlanUsage } from "@/lib/plan-limits-server";
import { ingestLimitPerMinute, MAX_SPANS_PER_REQUEST } from "@/lib/plan-limits";
import { claimOnce, consumeBatchLimit, consumeRateLimit, exchangeStrings, extendClaim, getStrings, releaseClaim, updateString } from "@/lib/redis-cache";
import { exceptionFromEvents } from "@/lib/otel-exception";
import { getStoredUsage, storedRunIds } from "@/lib/tinybird";
import { idleAgentLoads, withoutHealthChecks } from "@/lib/otel-health-checks";
import { withoutOddValues } from "@/lib/otel-odd-values";
import { parseWellFormed } from "@/lib/well-formed";
import { failUnanswered, rememberCalls } from "@/lib/otel-call-memory";
import { failDeadRuns } from "@/lib/otel-run-outcome";
import { readWebRequests } from "@/lib/otel-web-requests";
import { idleJobSteps, liveKitTraces, readLiveKitCalls } from "@/lib/otel-livekit";
import { pipecatTraces, readPipecatCalls } from "@/lib/otel-pipecat";
import { CALL_SCOPES } from "@/lib/voice-calls/call-ending";
import { TRACE_ID_KEY, takeOffUsageInside } from "@/lib/otel-agent-usage";
import { type CallReport, countCallsOnce, forgetSteps } from "@/lib/otel-repeated-calls";
import { decodeTracesRequest, encodeTracesResponse } from "@/lib/otlp-protobuf";

const MAX_BODY_BYTES = 4 * 1024 * 1024; // 4MB for batched OTLP traces
const QUEUE_SEND_CONCURRENCY = 25;
/** Same de-duplication window and key as /api/ingest, so a retried export does not store a span twice. */
const SEEN_SPAN_TTL_SECONDS = 24 * 60 * 60;
const PENDING_SPAN_TTL_SECONDS = 60;
/** Value of a claim whose span is not saved yet; `extendClaim` replaces it with "1". */
const STORING = "storing";
/** An export that storage failed on has used its share of the per-minute limit, so sending it again is free this often within this time. */
const PAID_RETRIES = 20;
const PAID_RETRY_TTL_SECONDS = 10 * 60;
/** How long a voice call is remembered after its last export with a model request. */
const VOICE_CALL_TTL_SECONDS = 2 * 60 * 60;
/** How long a web request without an agent step waits for an agent that goes on after the answer. */
const WEB_REQUEST_TTL_SECONDS = 60 * 60;
/** How long the model calls of a trace are remembered, to recognize a second report of the same call. */
const REPORTED_CALLS_TTL_SECONDS = 60 * 60;
/**
 * Tracers that send a whole run by themselves and report every model call once. Their usage is stored as sent, without looking
 * for a second report of the same call.
 */
const COUNTED_ONCE_SCOPES = new Set(["jas"]);
/** Amazon's tracer reports input tokens the way Bedrock does: without the ones read from or written to the prompt cache. */
const BEDROCK_SCOPE = "opentelemetry.instrumentation.botocore.bedrock-runtime";
const PAID_INGEST_LIMIT_PER_MINUTE = Number(process.env.UNCOIL_INGEST_LIMIT_PER_MINUTE ?? 6_000);

// ─── OTLP protobuf-JSON types ────────────────────────────────────
// See: https://opentelemetry.io/docs/specs/otlp/#otlphttp-response

interface OtlpKeyValue {
  key: string;
  value: {
    stringValue?: string;
    intValue?: string | number;
    doubleValue?: number;
    boolValue?: boolean;
    arrayValue?: { values: OtlpKeyValue["value"][] };
    kvlistValue?: { values: OtlpKeyValue[] };
  };
}

interface OtlpSpan {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  name: string;
  kind: number; // 1=INTERNAL, 2=SERVER, 3=CLIENT, 4=PRODUCER, 5=CONSUMER
  startTimeUnixNano?: string | number;
  endTimeUnixNano?: string | number;
  attributes?: OtlpKeyValue[];
  events?: {
    name: string;
    timeUnixNano?: string | number;
    attributes?: OtlpKeyValue[];
  }[];
  status?: {
    code?: number; // 0=UNSET, 1=OK, 2=ERROR
    message?: string;
  };
  /** Set by failDeadRuns: the id of the model call that ended the run. */
  failedBy?: string;
}

interface OtlpScopeSpans {
  scope?: { name?: string; version?: string };
  spans?: OtlpSpan[];
}

interface OtlpResourceSpans {
  resource?: {
    attributes?: OtlpKeyValue[];
  };
  scopeSpans?: OtlpScopeSpans[];
}

interface OtlpTracesExportRequest {
  resourceSpans: OtlpResourceSpans[];
}

// ─── Helpers ──────────────────────────────────────────────────────

function jsonString(value: unknown): string {
  if (value === undefined || value === null) return "";
  return typeof value === "string" ? value : JSON.stringify(value);
}

// Scalars become strings, booleans become "true"/"false", and arrays and key-value lists are kept as JSON.
function attrValueToString(value: OtlpKeyValue["value"] | undefined): string {
  if (!value) return "";
  if (value.stringValue !== undefined) return value.stringValue;
  if (value.intValue !== undefined) return String(value.intValue);
  if (value.doubleValue !== undefined) return String(value.doubleValue);
  if (value.boolValue !== undefined) return String(value.boolValue);
  if (value.arrayValue !== undefined) return JSON.stringify(value.arrayValue.values ?? []);
  if (value.kvlistValue !== undefined) return JSON.stringify(value.kvlistValue.values ?? []);
  return "";
}

function getAttr(attrs: OtlpKeyValue[] | undefined, key: string): string | undefined {
  if (!attrs) return undefined;
  const found = attrs.find((a) => a.key === key);
  if (!found) return undefined;
  return attrValueToString(found.value);
}

// OTLP JSON omits unset timestamps, so a missing or unparsable value is 0 instead of an error.
function nanoToMs(nano: string | number | undefined): number {
  // A number can't hold every nanosecond time, and rounding it moves some steps a millisecond back. Whole digits are cut as text instead.
  const ms = typeof nano === "string" && /^\d{7,}$/.test(nano) ? Number(nano.slice(0, -6)) : Math.floor(Number(nano ?? 0) / 1_000_000);
  return Number.isFinite(ms) ? ms : 0;
}

function nanoToIso(nano: string | number | undefined, fallback: string | number | undefined): string {
  const ms = nanoToMs(nano) || nanoToMs(fallback);
  return new Date(ms || Date.now()).toISOString();
}

function spanTypeFromKind(kind: number): string {
  switch (kind) {
    case 1: return "internal";
    case 2: return "server";
    case 3: return "llm_call"; // CLIENT kind = outbound LLM call
    case 4: return "producer";
    case 5: return "consumer";
    default: return "llm_call";
  }
}

// Resource attributes kept on every span of the resource so they can be queried in span metadata.
const RESOURCE_METADATA_KEYS = ["telemetry.sdk.name", "telemetry.sdk.language", "host.name", "service.namespace", "gen_ai.system"];
const MAX_RESOURCE_METADATA_VALUE_LENGTH = 256;

function addResourceMetadata(metadata: Record<string, unknown>, resourceAttrs: OtlpKeyValue[] | undefined) {
  for (const key of RESOURCE_METADATA_KEYS) {
    if (key in metadata) continue; // the span's own attribute wins
    const value = getAttr(resourceAttrs, key);
    if (value) metadata[key] = value.slice(0, MAX_RESOURCE_METADATA_VALUE_LENGTH);
  }
}

const GENAI_INPUT_EVENTS: Record<string, string> = {
  "gen_ai.system.message": "system",
  "gen_ai.user.message": "user",
  "gen_ai.assistant.message": "assistant",
  "gen_ai.tool.message": "tool",
};

// The text of a GenAI message event: the `content` attribute, else the `message` attribute
// (a JSON body whose `content` is used when present, otherwise the body is kept as is).
function genAiEventContent(attrs: OtlpKeyValue[] | undefined): string {
  const content = getAttr(attrs, "content");
  if (content) return content;
  const message = getAttr(attrs, "message");
  if (!message) return "";
  try {
    const parsed: unknown = JSON.parse(message);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const body = (parsed as { content?: unknown }).content;
      if (typeof body === "string" && body) return body;
    }
  } catch {
    // Not JSON: the message is plain text.
  }
  return message;
}

// Prompt and completion for spans that carry them as GenAI events instead of attributes.
// One input message is its text; several become a JSON list of { role, content }.
function mapGenAiEvents(events: OtlpSpan["events"]): { input?: string; output?: string } {
  const inputs: { role: string; content: string }[] = [];
  const outputs: string[] = [];
  for (const event of events ?? []) {
    const role = GENAI_INPUT_EVENTS[event.name];
    const content = role || event.name === "gen_ai.choice" ? genAiEventContent(event.attributes) : "";
    if (!content) continue;
    if (role) inputs.push({ role, content });
    else outputs.push(content);
  }
  return {
    input: inputs.length === 0 ? undefined : inputs.length === 1 ? inputs[0].content : JSON.stringify(inputs),
    output: outputs.length === 0 ? undefined : outputs.join("\n"),
  };
}

// `gen_ai.input.messages` / `gen_ai.output.messages` hold a JSON list of { role, parts: [{ type, content }] }.
// Text parts become the same shape as GenAI events: one input message is its text, several a JSON list
// of { role, content }; outputs are joined. Anything that does not parse is kept as sent.
// With content capture off some exporters still send the list with only the type, id and tool name of each part.
// That is the same as no text, except for a reply that names the tools it calls.
function semconvMessages(value: string, isInput: boolean): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return value;
  }
  if (!Array.isArray(parsed)) return value;
  const messages = parsed.flatMap((message: { role?: unknown; parts?: unknown }) => {
    const parts = Array.isArray(message?.parts) ? message.parts : [];
    const content = parts.map((part: { content?: unknown }) => (typeof part?.content === "string" ? part.content : "")).filter(Boolean).join("\n");
    return content ? [{ role: typeof message.role === "string" ? message.role : "user", content }] : [];
  });
  if (messages.length === 0) {
    const bareKeys = isInput ? ["type", "id", "name"] : ["type", "id"];
    const bare = parsed.every((message: { parts?: unknown }) =>
      Array.isArray(message?.parts) && message.parts.every((part) => Object.keys(part ?? {}).every((key) => bareKeys.includes(key))));
    return bare ? "" : value;
  }
  if (!isInput) return messages.map((message) => message.content).join("\n");
  return messages.length === 1 ? messages[0].content : JSON.stringify(messages);
}

// `gen_ai.operation.name` says what a GenAI step did. Other operations fall back to the span kind.
const GENAI_OPERATION_TYPES = new Map([
  ["chat", "llm_call"], ["text_completion", "llm_call"], ["generate_content", "llm_call"], ["completion", "llm_call"], ["acompletion", "llm_call"], ["embeddings", "llm_call"],
  ["execute_tool", "tool_call"],
  ["invoke_agent", "internal"], ["create_agent", "internal"], ["invoke_workflow", "internal"],
]);

// Indexed message attributes: OpenInference (`llm.input_messages.0.message.content`) and
// OpenLLMetry (`gen_ai.prompt.0.content`, `gen_ai.completion.0.content`).
const INDEXED_MESSAGE_KEY = /^(?:llm\.(input|output)_messages\.(\d+)\.message\.(role|content)|gen_ai\.(prompt|completion)\.(\d+)\.(role|content))$/;
const INDEXED_TOOL_CALL_KEY = /^llm\.output_messages\.(\d+)\.message\.tool_calls\.(\d+)\.tool_call\.function\.(name|arguments)$/;

function mapIndexedMessages(attrs: OtlpKeyValue[]): { input?: string; output?: string; toolCalls: string[]; keys: Set<string> } {
  const inputs = new Map<number, { role?: string; content?: string }>();
  const outputs = new Map<number, { role?: string; content?: string }>();
  const calls = new Map<string, { name?: string; arguments?: string }>();
  const keys = new Set<string>();
  for (const attr of attrs) {
    const m = INDEXED_MESSAGE_KEY.exec(attr.key);
    if (m) {
      keys.add(attr.key);
      const isInput = (m[1] ?? m[4]) === "input" || m[4] === "prompt";
      const index = Number(m[2] ?? m[5]);
      const field = (m[3] ?? m[6]) as "role" | "content";
      const target = isInput ? inputs : outputs;
      target.set(index, { ...target.get(index), [field]: attrValueToString(attr.value) });
      continue;
    }
    const c = INDEXED_TOOL_CALL_KEY.exec(attr.key);
    if (c) {
      keys.add(attr.key);
      const id = `${c[1]}.${c[2]}`;
      calls.set(id, { ...calls.get(id), [c[3]]: attrValueToString(attr.value) });
    }
  }
  const ordered = (map: Map<number, { role?: string; content?: string }>) =>
    [...map.entries()].sort((a, b) => a[0] - b[0]).map(([, message]) => message).filter((message) => message.content);
  const inputMessages = ordered(inputs);
  const outputMessages = ordered(outputs);
  return {
    // One message is its text; several become a JSON list of { role, content }, like GenAI events.
    input: inputMessages.length === 0 ? undefined : inputMessages.length === 1 ? inputMessages[0].content : JSON.stringify(inputMessages.map((message) => ({ role: message.role ?? "user", content: message.content }))),
    output: outputMessages.length === 0 ? undefined : outputMessages.map((message) => message.content).join("\n"),
    toolCalls: [...calls.values()].filter((call) => call.name).map((call) => `${call.name}(${call.arguments ?? ""})`),
    keys,
  };
}

function mapSpanAttributes(attrs: OtlpKeyValue[] | undefined): {
  input?: string;
  output?: string;
  costUsd?: number;
  modelId?: string;
  namesModel?: boolean;
  toolName?: string;
  spanType?: string;
  sessionId?: string;
  endUserId?: string;
  environment?: string;
  release?: string;
  tags: string[];
  traceName?: string;
  inputTokens?: number;
  outputTokens?: number;
  ttftMs?: number;
  retryCount?: number;
  errorType?: string;
  errorMessage?: string;
  isStreamChunk?: boolean;
  streamSequence?: number;
  streamFinal?: boolean;
  payloadFormat?: string;
  stackTrace?: string;
  timedOut?: boolean;
  timeoutMs?: number;
  metadata: Record<string, unknown>;
} {
  if (!attrs) return { metadata: {}, tags: [] };

  const metadata: Record<string, unknown> = {};
  let input: string | undefined;
  let output: string | undefined;
  let costUsd: number | undefined;
  let modelId: string | undefined;
  let systemId: string | undefined;
  let responseModelId: string | undefined;
  let toolName: string | undefined;
  let spanType: string | undefined;
  let sessionId: string | undefined;
  let endUserId: string | undefined;
  let environment: string | undefined;
  let release: string | undefined;
  let traceName: string | undefined;
  let tags: string[] = [];
  let inputTokens: number | undefined;
  let outputTokens: number | undefined;
  let ttftMs: number | undefined;
  let retryCount: number | undefined;
  let isStreamChunk: boolean | undefined;
  let streamSequence: number | undefined;
  let streamFinal: boolean | undefined;
  let payloadFormat: string | undefined;
  let stackTrace: string | undefined;
  let timedOut: boolean | undefined;
  let timeoutMs: number | undefined;

  const indexed = mapIndexedMessages(attrs);

  for (const attr of attrs) {
    const val = attrValueToString(attr.value);
    if (indexed.keys.has(attr.key)) continue;

    switch (attr.key) {
      // GenAI semantic conventions (OpenLLMetry, etc.)
      case "gen_ai.system":
      case "llm.provider": // OpenInference
      case "llm.system":
        systemId = val;
        metadata[attr.key] = val;
        break;
      case "gen_ai.response.model":
        responseModelId = val;
        break;
      case "gen_ai.request.model":
      case "ai.model.id":
      case "llm.model_name": // OpenInference
        modelId = val;
        break;
      case "gen_ai.usage.input_tokens":
      case "gen_ai.usage.prompt_tokens":
      case "ai.usage.input_tokens":
      case "llm.token_count.prompt":
        inputTokens = Number(val);
        metadata.inputTokens = inputTokens;
        break;
      case "gen_ai.usage.output_tokens":
      case "gen_ai.usage.completion_tokens":
      case "ai.usage.output_tokens":
      case "llm.token_count.completion":
        outputTokens = Number(val);
        metadata.outputTokens = outputTokens;
        break;
      case "gen_ai.usage.cache_read.input_tokens":
      case "gen_ai.usage.cache_read_input_tokens":
      case "llm.token_count.prompt_details.cache_read":
        metadata[attr.key] = val;
        metadata.cacheReadTokens = Number(val);
        break;
      case "gen_ai.usage.cache_creation.input_tokens":
      case "gen_ai.usage.cache_creation_input_tokens":
      case "llm.token_count.prompt_details.cache_write":
        metadata[attr.key] = val;
        metadata.cacheWriteTokens = Number(val);
        break;
      case "gen_ai.usage.total_cost":
      case "gen_ai.usage.cost":
      case "llm.cost.total":
      case "llm.usage.total_cost":
      case "ai.cost.usd":
      case "gen_ai.cost.total_cost": // LiteLLM
        costUsd = Number(val);
        break;
      case "gen_ai.prompt":
      case "ai.input":
      case "input.value":
      case "traceloop.entity.input": // OpenLLMetry
        input = val;
        break;
      case "gen_ai.input.messages": // GenAI semantic conventions 1.37+ (LiteLLM, newer OpenTelemetry instrumentations)
        input = semconvMessages(val, true);
        if (val && !input) metadata.contentRecorded = false;
        break;
      case "gen_ai.completion":
      case "ai.output":
      case "output.value":
      case "traceloop.entity.output":
        output = val;
        break;
      case "gen_ai.output.messages":
        output = semconvMessages(val, false);
        if (val && !output) metadata.contentRecorded = false;
        break;
      case "ai.tool.name":
      case "gen_ai.tool.name":
      case "tool.name":
        toolName = val;
        break;
      case "ai.span.type":
        spanType = val;
        break;
      case "openinference.span.kind":
        if (val === "LLM") spanType ??= "llm_call";
        else if (val === "TOOL") spanType ??= "tool_call";
        else if (val === "AGENT" || val === "CHAIN") spanType ??= "internal";
        break;
      case "traceloop.span.kind": // OpenLLMetry: workflow, task, agent, tool
        if (val === "tool") spanType ??= "tool_call";
        else if (val) spanType ??= "internal";
        metadata[attr.key] = val;
        break;
      case "traceloop.entity.name":
        metadata[attr.key] = val;
        break;
      case "session.id":
      case "ai.session.id":
      case "gen_ai.conversation.id":
        sessionId = val;
        break;
      case "enduser.id":
      case "user.id": // OpenInference
      case "ai.user.id":
        endUserId = val;
        break;
      case "deployment.environment.name":
      case "environment":
        environment = val;
        break;
      case "service.version":
      case "release":
        release = val;
        break;
      case "uncoil.tags":
      case "ai.tags":
        tags = val.split(",").map((tag) => tag.trim()).filter(Boolean);
        break;
      case "uncoil.trace.name":
      case "ai.trace.name":
        traceName = val;
        break;
      case "gen_ai.latency.time_to_first_token":
      case "gen_ai.time_to_first_token_ms":
      case "ai.ttft_ms":
        ttftMs = Number(val);
        metadata.ttftMs = ttftMs;
        break;
      case "uncoil.retry_count":
      case "ai.retry_count":
        retryCount = Number(val);
        metadata.retryCount = retryCount;
        break;
      case "uncoil.stream.chunk":
        isStreamChunk = val === "true" || val === "1";
        break;
      case "uncoil.stream.sequence":
        streamSequence = Number(val);
        break;
      case "uncoil.stream.final":
        streamFinal = val !== "false" && val !== "0";
        break;
      case "uncoil.payload.format":
        payloadFormat = val;
        break;
      case "exception.stacktrace":
      case "error.stacktrace":
        stackTrace = val;
        break;
      case "uncoil.timeout":
      case "ai.timeout":
        timedOut = val === "true" || val === "1";
        break;
      case "uncoil.timeout_ms":
      case "ai.timeout_ms":
        timeoutMs = Number(val);
        break;
      default:
        metadata[attr.key] = val;
    }
  }

  input ??= indexed.input;
  output ??= indexed.output;
  // A model reply that only calls tools has no text: show the calls so the step is not empty.
  if (!output && indexed.toolCalls.length > 0) output = indexed.toolCalls.join("\n");

  // The response model (the model version that answered) wins, then the request model, then the provider name.
  const namesModel = Boolean(responseModelId || modelId);
  modelId = responseModelId || modelId || systemId;
  return { input, output, costUsd, modelId, namesModel, toolName, spanType, sessionId, endUserId, environment, release, tags, traceName, inputTokens, outputTokens, ttftMs, retryCount, isStreamChunk, streamSequence, streamFinal, payloadFormat, stackTrace, timedOut, timeoutMs, metadata };
}

/** The key that marks a step as stored. */
const seenKeyOf = (span: SpanEvent) => `ingest-seen:${span.projectDocId}:${span.spanId}:${span.streamSequence}:${span.createdAt}`;

// ─── Route handler ────────────────────────────────────────────────

const countSpans = (resourceSpans: OtlpTracesExportRequest["resourceSpans"]) => resourceSpans.reduce(
  (total, resource) => total + (resource.scopeSpans ?? []).reduce((scopeTotal, scope) => scopeTotal + (scope.spans ?? []).length, 0),
  0,
);

async function handlePost(request: NextRequest) {
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > MAX_BODY_BYTES) {
    return Response.json({ error: "Payload too large" }, { status: 413 });
  }

  // Auth: same Bearer token scheme as native ingest
  const authHeader = request.headers.get("authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return Response.json({ error: "Invalid API key" }, { status: 401 });
  }

  const apiKey = authHeader.slice(7).trim();
  if (!isUncoilApiKey(apiKey)) {
    return Response.json({ error: "Invalid API key" }, { status: 401 });
  }
  const wrongRegion = getWrongRegionApiKeyResponse(apiKey);
  if (wrongRegion) return wrongRegion;

  const contentType = request.headers.get("content-type")?.toLowerCase() ?? "";
  const isProtobuf = contentType.includes("protobuf");

  // OTLP exporters gzip by default. Only gzip and identity are understood.
  const contentEncoding = request.headers.get("content-encoding")?.trim().toLowerCase() ?? "";
  if (contentEncoding && contentEncoding !== "identity" && contentEncoding !== "gzip" && contentEncoding !== "x-gzip") {
    return Response.json({ error: "Unsupported Content-Encoding. Send the body uncompressed or with gzip." }, { status: 415 });
  }

  let body: OtlpTracesExportRequest;
  let bodyHash: string;
  try {
    let rawBytes = Buffer.from(await request.arrayBuffer());
    if (rawBytes.byteLength > MAX_BODY_BYTES) {
      return Response.json({ error: "Payload too large" }, { status: 413 });
    }
    if (contentEncoding.endsWith("gzip")) {
      try {
        // The cap applies to the decompressed size, so a small compressed bomb is stopped early.
        rawBytes = gunzipSync(rawBytes, { maxOutputLength: MAX_BODY_BYTES });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ERR_BUFFER_TOO_LARGE") {
          return Response.json({ error: "Payload too large" }, { status: 413 });
        }
        return Response.json({ error: "Invalid gzip body" }, { status: 422 });
      }
    }
    bodyHash = createHash("sha256").update(rawBytes).digest("hex");
    body = isProtobuf
      ? (decodeTracesRequest(new Uint8Array(rawBytes)) as unknown as OtlpTracesExportRequest)
      : (parseWellFormed(rawBytes.toString("utf8")) as OtlpTracesExportRequest);
  } catch {
    return Response.json({ error: isProtobuf ? "Invalid protobuf body" : "Invalid JSON body" }, { status: 422 });
  }

  if (!body || typeof body !== "object" || !Array.isArray(body.resourceSpans)) {
    return Response.json({ error: "Request body must be an OTLP JSON object with a resourceSpans array" }, { status: 422 });
  }

  // Resolve project from API key
  const convex = getConvexClient();
  const apiKeyHash = hashApiKey(apiKey);
  // Valid keys are remembered for 30 seconds, so a deleted key can keep working for up to 30 seconds.
  let project: FunctionReturnType<typeof api.projects.getProjectByApiKey>;
  try {
    project = await cachedProjectForKey<FunctionReturnType<typeof api.projects.getProjectByApiKey>>(apiKeyProjectCache, apiKeyHash, () =>
      convex.query(api.projects.getProjectByApiKey, { apiKeyHash }),
    );
  } catch (error) {
    await reportHandledError("POST /api/otel key lookup", error);
    return tryAgainResponse("Uncoil could not check the API key right now. Retry this export.");
  }

  if (!project) {
    const paused = await pausedKeyResponse(apiKeyHash);
    if (paused) return paused;
    return Response.json({ error: "Invalid API key" }, { status: 401 });
  }

  const denied = keyAccessError(project, "send");
  if (denied) return denied;

  const { resourceSpans, dropped } = withoutOddValues<OtlpResourceSpans>(body.resourceSpans);
  body.resourceSpans = withoutHealthChecks(resourceSpans);
  const sentSpanCount = countSpans(body.resourceSpans);
  if (sentSpanCount > MAX_SPANS_PER_REQUEST) {
    return Response.json(
      { error: `A request can carry at most ${MAX_SPANS_PER_REQUEST} spans. Send smaller batches.`, code: "too_many_spans" },
      { status: 413 },
    );
  }
  const ingestLimit = ingestLimitPerMinute(project.planTier, PAID_INGEST_LIMIT_PER_MINUTE);
  /** Set when storage failed on this exact export, so only spans that already counted can use it. */
  const paidKey = `ingest-paid:${project._id}:${bodyHash}`;
  let quota;
  try {
    const [paid] = await getStrings([paidKey]);
    quota = paid && (await consumeRateLimit(`${paidKey}:retries`, 1, PAID_RETRIES, PAID_RETRY_TTL_SECONDS)).allowed
      ? { allowed: true, remaining: 0, retryAfterSeconds: 0 }
      : await consumeBatchLimit(`ingest:${project._id}`, sentSpanCount, ingestLimit, 60);
  } catch {
    return tryAgainResponse("Ingestion quota service unavailable. Retry this export.");
  }
  if (!quota.allowed) {
    await recordRateLimitStrike(project, hashApiKey(apiKey));
    return Response.json(
      { error: "Ingestion rate limit exceeded", code: "rate_limit_exceeded", retryAfterSeconds: quota.retryAfterSeconds },
      { status: 429, headers: { "Retry-After": String(quota.retryAfterSeconds), "X-RateLimit-Remaining": "0" } },
    );
  }

  const webKey = `otel-web:${project._id}:`;
  let web;
  try {
    web = await readWebRequests(body.resourceSpans, pipecatTraces(body.resourceSpans), {
    exchange: async (entries, keys) => {
      const found = await exchangeStrings(entries.map(([key, text]) => [webKey + key, text]), keys.map((key) => webKey + key), WEB_REQUEST_TTL_SECONDS);
      return new Map([...found].map(([key, text]) => [key.slice(webKey.length), text]));
    },
    stored: async (traceIds) => (await storedRunIds(String(project._id), traceIds.map((traceId) => `otel_${traceId}`))).map((runId) => runId.slice("otel_".length)),
    });
  } catch (error) {
    await reportHandledError("POST /api/otel web requests", error);
    return tryAgainResponse("Uncoil could not look up the start of these runs right now. Retry this export.");
  }
  body.resourceSpans = web.resourceSpans;
  // After the limit per minute, because this writes to Redis for every call in the export.
  const calls = await rememberCalls(body.resourceSpans, (traceId, change) => updateString(`otel-voice:${project._id}:${traceId}`, VOICE_CALL_TTL_SECONDS, change));
  body.resourceSpans = failUnanswered(readPipecatCalls(readLiveKitCalls(body.resourceSpans), calls, MAX_SPANS_PER_REQUEST - sentSpanCount), calls);
  // A voice call has its own rule for a call nobody answered.
  const voiceCalls = new Set([...liveKitTraces(body.resourceSpans), ...pipecatTraces(body.resourceSpans)]);
  const platformCalls = new Set<string>();
  for (const { scope, spans } of body.resourceSpans.flatMap((resource) => resource.scopeSpans ?? [])) {
    if (CALL_SCOPES.has(scope?.name ?? "")) for (const span of spans ?? []) platformCalls.add(span.traceId);
  }
  // The agent of a request that was kept aside still works, so its failures so far say nothing about how the run ends.
  const outcomeKeyOf = (traceId: string) => `otel-outcome:${project._id}:${traceId}`;
  body.resourceSpans = await failDeadRuns(body.resourceSpans, new Set([...voiceCalls, ...platformCalls, ...web.joined]), {
    update: (traceId, change) => updateString(outcomeKeyOf(traceId), SEEN_SPAN_TTL_SECONDS, change),
    read: (traceIds) => getStrings(traceIds.map(outcomeKeyOf)),
  });
  // The tool steps made from a call's messages count like any other step.
  const requestedSpanCount = countSpans(body.resourceSpans);

  const countedAt = new Date();
  const reserved = { day: false, month: false };
  const overPlanLimit = await planLimitResponse(project, requestedSpanCount, countedAt, reserved);
  if (overPlanLimit) return overPlanLimit;

  const projectDocId = project._id as Id<"projects">;
  const now = Date.now();
  const redactionEnabled = project.redactionEnabled !== false;
  const redactionRules = project.redactionRules?.length ? project.redactionRules : [...DEFAULT_REDACTION_RULES];
  // One limit for the whole request, so many small steps cost no more than one large one.
  const encoded = encodedLimit();
  // Some exporters send a number or an object here, and one such step must not stop the others in the request.
  const cleanError = (value: unknown, fromCall: boolean) => {
    const text = typeof value === "string" ? value : JSON.stringify(value) ?? "";
    // The error of a call's tool is the tool's own answer, so it can hold what the caller said.
    if (redactionEnabled && fromCall) return redactPayload(text, redactionRules, encoded);
    return redactionEnabled && redactionRules.includes("api_key") ? redactErrorText(text, encoded) : text;
  };

  // "Key last used" is rewritten at most once per interval; the write also confirms the key is still active.
  const keyUse = await recordKeyUse(
    project,
    now,
    () => convex.mutation(api.projects.markApiKeyUsed, { projectId: projectDocId, apiKeyHash, lastUsedAt: now }),
    () => apiKeyProjectCache.delete(apiKeyHash),
  );
  if (keyUse === "revoked") {
    await refundPlanUsage(project, requestedSpanCount, countedAt, reserved);
    return Response.json({ error: "Invalid API key" }, { status: 401 });
  }

  // Map OTel spans → internal span payloads
  let pending: SpanEvent[] = [];
  const keysInRequest = new Set<string>();
  /** A step without any time is stamped with the moment it arrives, so sending it again stores it again. */
  let everyStepHasTime = true;
  /** Agent steps that report usage of their own, per run. */
  const agentsWithUsage = new Map<string, SpanEvent[]>();
  const parentsInRequest: [string, string][] = [];
  const traceBySpan = new Map<unknown, string>();
  /** Model calls with usage, per trace and step. */
  const callsByTrace = new Map<string, Map<string, { step: SpanEvent; report: CallReport }>>();
  const idle = new Set([...idleJobSteps(body.resourceSpans), ...idleAgentLoads(body.resourceSpans)]);
  if (idle.size > 0) {
    // A run that has steps from an earlier export needs this one to end. When that cannot be looked up, it is kept.
    const runIds = [...idle].map((traceId) => `otel_${traceId}`);
    for (const runId of await storedRunIds(projectDocId, runIds).catch(() => runIds)) idle.delete(runId.slice("otel_".length));
  }

  for (const resourceSpans of body.resourceSpans) {
    // A span without a model is labelled with the service of the resource that sent it.
    const defaultServiceName = getAttr(resourceSpans.resource?.attributes, "service.name") ?? "";
    for (const scopeSpans of resourceSpans.scopeSpans ?? []) {
      for (const otelSpan of scopeSpans.spans ?? []) {
        if (idle.has(otelSpan.traceId)) continue;
        const fromCall = voiceCalls.has(otelSpan.traceId) || CALL_SCOPES.has(scopeSpans.scope?.name ?? "");
        const attrs = mapSpanAttributes(otelSpan.attributes);
        parentsInRequest.push([otelSpan.spanId, otelSpan.parentSpanId ?? ""]);
        const operation = getAttr(otelSpan.attributes, "gen_ai.operation.name");
        const countedOnce = COUNTED_ONCE_SCOPES.has(scopeSpans.scope?.name ?? "") && Boolean(operation);
        // A tool call has no tokens, and an agent step without text is stored without its own, so keeping them never adds to a run's cost.
        const isToolOrAgent = operation === "execute_tool" || operation === "invoke_agent";
        // The steps of a voice call were worked out before this, from what its framework or platform sends.
        if (!fromCall || operation === "execute_tool") attrs.spanType ??= GENAI_OPERATION_TYPES.get(operation ?? "");
        if (operation === "execute_tool") {
          attrs.input ??= getAttr(otelSpan.attributes, "gen_ai.tool.call.arguments");
          attrs.output ??= getAttr(otelSpan.attributes, "gen_ai.tool.call.result");
        }
        // Input tokens include the cached ones, except from this tracer.
        if (scopeSpans.scope?.name === BEDROCK_SCOPE && attrs.inputTokens !== undefined) {
          const { read, write } = cacheTokensFrom(attrs.metadata);
          attrs.inputTokens += read + write;
          attrs.metadata.inputTokens = attrs.inputTokens;
        }
        if (countedOnce) {
          const cacheWrite = Number(getAttr(otelSpan.attributes, "gen_ai.usage.cache_write.input_tokens"));
          if (cacheWrite > 0) attrs.metadata.cacheWriteTokens ??= cacheWrite;
        }
        // Run status is read from spanType alone, so a failed span (status code 2) is sent
        // as "error" and its original type is kept in metadata.
        addResourceMetadata(attrs.metadata, resourceSpans.resource?.attributes);
        const mappedSpanType = attrs.spanType ?? spanTypeFromKind(otelSpan.kind);
        const isErrorSpan = otelSpan.status?.code === 2;
        if (isErrorSpan && mappedSpanType !== "error") attrs.metadata.otelSpanType = mappedSpanType;
        const spanType = isErrorSpan ? "error" : mappedSpanType;

        const exception = exceptionFromEvents(otelSpan.events);
        const errorText = otelSpan.status?.message || exception?.message || "error";

        // Prompt and completion attributes win; GenAI events fill in when they are absent.
        const fromEvents = mapGenAiEvents(otelSpan.events);
        const input = attrs.input ?? fromEvents.input ?? "";
        const output = attrs.output ?? fromEvents.output ?? (isErrorSpan ? errorText : "");

        // A root span (no parent) closes its trace, so it is kept even when empty and
        // sent as run_end, or error when it failed, so the run stops showing as running.
        const isRootSpan = !otelSpan.parentSpanId;
        // A model call without text still has its tokens and cost. A call two tracers report is counted once further down.
        const usage = (attrs.inputTokens ?? 0) + (attrs.outputTokens ?? 0);
        const isModelCall = !fromCall && mappedSpanType === "llm_call" && Boolean(attrs.namesModel) && usage > 0;
        // Other empty child spans are skipped, except tool calls, agents, and the model steps of a voice call: LiveKit can leave
        // the words out. A missing step breaks the nesting under it.
        const isVoiceStep = voiceCalls.has(otelSpan.traceId) && Boolean(attrs.spanType || attrs.toolName || attrs.modelId || operation);
        if (!input && !output && !isRootSpan && !isVoiceStep && !countedOnce && !isToolOrAgent && !isModelCall) continue;
        if (!input && !attrs.output && !fromEvents.output && !isVoiceStep && (countedOnce || isToolOrAgent || isModelCall)) attrs.metadata.contentRecorded = false;
        if (isRootSpan) attrs.metadata.otelSpanType = spanType;

        // Use traceId as runId (or a custom attribute override)
        const ownRunId = getAttr(otelSpan.attributes, "ai.run.id");
        const runId = ownRunId ?? `otel_${otelSpan.traceId}`;
        const closesRun = isRootSpan && !isErrorSpan && ownRunId === undefined;

        // An agent step reports the usage of the model calls inside it, so one kept without content adds no tokens or cost of its own.
        const repeatsChildUsage = !input && !output && !isRootSpan && (attrs.spanType === "internal" || (isToolOrAgent && !countedOnce));
        const inputTokens = repeatsChildUsage ? 0 : attrs.inputTokens ?? Number(attrs.metadata.inputTokens ?? 0);
        const outputTokens = repeatsChildUsage ? 0 : attrs.outputTokens ?? Number(attrs.metadata.outputTokens ?? 0);
        // In a voice call only a model request may look like one, so the turns and checks around it have none. A failed one gives its name to the failure.
        // A failed step that names no model is no failed model call, so it does not get the service name as one.
        const isOwnFailure = isErrorSpan && !fromCall && attrs.spanType !== "llm_call";
        const modelId = attrs.modelId ?? (isOwnFailure ? "" : voiceCalls.has(otelSpan.traceId) && mappedSpanType !== "llm_call" ? (isErrorSpan && !attrs.toolName ? otelSpan.name : "") : defaultServiceName);
        const call = { spanType: mappedSpanType, tags: attrs.tags, metadata: { ...attrs.metadata, otelSpanType: mappedSpanType } };
        const listed = resolveCost(repeatsChildUsage ? 0 : attrs.costUsd, modelId, inputTokens, outputTokens, project.modelPrices, currentListPrices(nanoToIso(otelSpan.startTimeUnixNano, otelSpan.endTimeUnixNano)), [true, "true"].includes(attrs.metadata.costKnown as never), cacheTokensFrom(attrs.metadata), isOneModelCall(call));
        const cost = withLivePrice(listed, { ...call, modelId, inputTokens, outputTokens });
        // Token totals on a span that is not a model call and names no model usually repeat its child calls, so
        // only a broken cost makes such a span unknown.
        const totalsOnly = !attrs.namesModel && mappedSpanType !== "llm_call" && (attrs.costUsd === undefined || (Number.isFinite(attrs.costUsd) && attrs.costUsd >= 0));
        const metadata = withCostSource(attrs.metadata, totalsOnly && cost.source === "unpriced" ? "none" : cost.source);

        const payload: SpanEvent = {
          spanId: otelSpan.spanId,
          runId,
          projectId: projectDocId,
          projectDocId,
          spanType: isRootSpan ? (otelSpan.status?.code === 2 ? "error" : "run_end") : spanType,
          input: redactionEnabled ? redactPayload(input, redactionRules, encoded) : jsonString(input),
          output: redactionEnabled ? redactPayload(output, redactionRules, encoded) : jsonString(output),
          // A missing timestamp, or an end before the start (clock skew), gives 0 instead of a negative duration.
          // A root that ends well is rounded up to the next millisecond: a failed step can end in the same one, also
          // in an earlier export, and the run closes last.
          latencyMs: nanoToMs(otelSpan.endTimeUnixNano) && nanoToMs(otelSpan.startTimeUnixNano)
            ? Math.max(0, nanoToMs(otelSpan.endTimeUnixNano) - nanoToMs(otelSpan.startTimeUnixNano) + (closesRun ? 1 : 0))
            : 0,
          costUsd: cost.costUsd,
          modelId,
          toolName: attrs.toolName ?? "",
          metadata: redactionEnabled ? redactRecord(metadata, redactionRules, 0, encoded) : metadata,
          parentSpanId: otelSpan.parentSpanId ?? "",
          sessionId: attrs.sessionId ?? getAttr(resourceSpans.resource?.attributes, "session.id") ?? "",
          endUserId: attrs.endUserId ?? getAttr(resourceSpans.resource?.attributes, "enduser.id") ?? "",
          environment: attrs.environment ?? getAttr(resourceSpans.resource?.attributes, "deployment.environment.name") ?? "",
          release: attrs.release ?? getAttr(resourceSpans.resource?.attributes, "service.version") ?? "",
          tags: attrs.tags,
          traceName: attrs.traceName ?? otelSpan.name,
          inputTokens,
          outputTokens,
          ttftMs: attrs.ttftMs ?? Number(attrs.metadata.ttftMs ?? 0),
          retryCount: attrs.retryCount ?? Number(attrs.metadata.retryCount ?? 0),
          errorType: isErrorSpan ? cleanError(exception?.type || "otel_error", fromCall) : "",
          errorMessage: isErrorSpan ? cleanError(errorText, fromCall) : "",
          isStreamChunk: attrs.isStreamChunk ?? false,
          streamSequence: attrs.streamSequence ?? 0,
          streamFinal: attrs.streamFinal ?? true,
          payloadFormat: attrs.payloadFormat ?? "json",
          stackTrace: cleanError(attrs.stackTrace ?? exception?.stacktrace ?? "", fromCall),
          timedOut: attrs.timedOut ?? false,
          timeoutMs: attrs.timeoutMs ?? 0,
          // Every step is stamped with its start; the run's finish time is start plus latency. A run id set by the
          // sender can join several traces, so those roots keep their end time and the run stays open until the last one.
          createdAt: isRootSpan && ownRunId !== undefined
            ? nanoToIso(otelSpan.endTimeUnixNano, otelSpan.startTimeUnixNano)
            : nanoToIso(otelSpan.startTimeUnixNano, otelSpan.endTimeUnixNano),
        };

        // Added after redaction, which could take the digits of an id for a card or phone number.
        if (otelSpan.failedBy) payload.metadata = { ...(payload.metadata as Record<string, unknown>), causeStepId: otelSpan.failedBy };

        // A step the export holds twice is stored and counted once.
        const seenKey = seenKeyOf(payload);
        if (keysInRequest.has(seenKey)) continue;
        keysInRequest.add(seenKey);
        if (!nanoToMs(otelSpan.startTimeUnixNano) && !nanoToMs(otelSpan.endTimeUnixNano)) everyStepHasTime = false;
        if (!fromCall && !countedOnce) {
          // Added after redaction, which could take the digits of an id for a card or phone number.
          if (ownRunId !== undefined) payload.metadata = { ...(payload.metadata as Record<string, unknown>), [TRACE_ID_KEY]: otelSpan.traceId };
          // `ai.span.type` is set by hand, so usage on such a step is taken as its own.
          const isAgent = attrs.spanType === "internal" && getAttr(otelSpan.attributes, "ai.span.type") === undefined;
          if (isAgent && inputTokens + outputTokens + cost.costUsd > 0) agentsWithUsage.set(runId, [...(agentsWithUsage.get(runId) ?? []), payload]);
          if (!isAgent && inputTokens + outputTokens > 0) {
            const startMs = nanoToMs(otelSpan.startTimeUnixNano);
            const calls = callsByTrace.get(otelSpan.traceId) ?? new Map();
            callsByTrace.set(otelSpan.traceId, calls.set(otelSpan.spanId, { step: payload, report: {
              spanId: otelSpan.spanId, parentSpanId: payload.parentSpanId, scope: scopeSpans.scope?.name ?? "",
              responseId: getAttr(otelSpan.attributes, "gen_ai.response.id") ?? "",
              models: [...new Set([modelId, getAttr(otelSpan.attributes, "gen_ai.request.model") ?? ""])].filter(Boolean),
              startMs, endMs: startMs + payload.latencyMs, tokens: `${inputTokens}:${outputTokens}`,
              priced: cost.source === "unpriced" ? 0 : cost.source === "list" ? 1 : 2, hasText: Boolean(input || output),
            } }));
          }
        }
        traceBySpan.set(payload, `otel_${otelSpan.traceId}`);
        pending.push(payload);
      }
    }
  }

  // A call that two instrumentations report is counted on one of their steps.
  const callsKeyOf = (traceId: string) => `otel-calls:${projectDocId}:${traceId}`;
  const secondReports = new Set<SpanEvent>();
  const parentIds = new Set(pending.map((span) => span.parentSpanId));
  await Promise.all([...callsByTrace].map(async ([traceId, calls]) => {
    const reports = [...calls.values()].map(({ report }) => report);
    // Without Redis, reports are still matched inside this export.
    let { verdicts } = countCallsOnce(null, reports);
    await updateString(callsKeyOf(traceId), REPORTED_CALLS_TTL_SECONDS, (state) => {
      const next = countCallsOnce(state, reports);
      verdicts = next.verdicts;
      return next.state;
    }).catch((error) => console.error("Model calls were only matched inside this export:", error));
    for (const [spanId, { step, report }] of calls) {
      const { tokens, cost, hasStepInside } = verdicts.get(spanId)!;
      if (!tokens) Object.assign(step, { inputTokens: 0, outputTokens: 0 });
      if (!cost) step.costUsd = 0;
      if (tokens || cost) continue;
      // A second report without text says nothing new, so it is no step of its own. A root still closes its run, a failure is
      // kept, and so is a step with others inside it, which would lose their place.
      if (!report.hasText && step.parentSpanId && !hasStepInside && !parentIds.has(spanId)) secondReports.add(step);
      // The counted step says where the cost came from, or that its price is unknown.
      const metadata = { ...(step.metadata as Record<string, unknown>) };
      delete metadata.costSource;
      step.metadata = metadata;
    }
  }));
  pending = pending.filter((span) => !secondReports.has(span));

  // Model calls end before the agent around them, so earlier exports may hold steps of the same run.
  if (agentsWithUsage.size > 0) {
    const earlierSteps = await getStoredUsage(projectDocId, [...agentsWithUsage.keys()]).catch(async (error) => {
      await reportHandledError("POST /api/otel stored usage", error);
      return [];
    });
    const inRequest = new Set(pending.map((span) => span.spanId));
    for (const [runId, agents] of agentsWithUsage) {
      const earlier = earlierSteps.filter((step) => step.runId === runId && !inRequest.has(step.spanId));
      for (const step of earlier) traceBySpan.set(step, step.traceId ? `otel_${step.traceId}` : step.runId);
      const parents = new Map([...earlier.map((step): [string, string] => [step.spanId, step.parentSpanId]), ...parentsInRequest]);
      const inThisExport = [...new Map(pending.filter((span) => span.runId === runId).map((span) => [span.spanId, span])).values()];
      takeOffUsageInside(agents, [...earlier, ...inThisExport], parents, (step) => traceBySpan.get(step) ?? "");
    }
  }

  // Spans are stored before the export is answered, so a queue outage only delays alerts and
  // evaluations and never loses a span. If storage fails, the whole export gets a 503 and the
  // exporter retries it; spans already stored are then skipped by their de-duplication claim.
  const stored: SpanEvent[] = [];
  /** Claims of spans that another request stored, or was storing when its server stopped. */
  const storedElsewhere: string[] = [];
  /** Steps whose usage is saved, here or by another request, also when their run summary failed. */
  const usageSaved = new Set<SpanEvent>();
  let storageError: unknown;
  /** Steps that storage refused because of a value in them. Sending one again cannot help, so the exporter is told not to. */
  const refusedForGood = new Map<SpanEvent, unknown>();
  /** Set when storage failed on a whole group, so the groups after it are not tried. */
  let storageDown = false;
  /** Claims the spans no other request is storing, saves them together and remembers them. */
  const storeTogether = async (spans: SpanEvent[]) => {
    const claimed = new Set<SpanEvent>();
    const taken = new Set<SpanEvent>();
    await Promise.all(spans.map(async (span) => {
      try {
        ((await claimOnce(seenKeyOf(span), PENDING_SPAN_TTL_SECONDS, STORING)) ? claimed : taken).add(span);
      } catch {
        // Redis is unavailable: store the span rather than risk dropping it.
      }
    }));
    for (const span of taken) { storedElsewhere.push(seenKeyOf(span)); usageSaved.add(span); }
    const ours = spans.filter((span) => !taken.has(span));
    if (ours.length === 0) return;
    try {
      const refused = await persistSpans(ours, (span) => usageSaved.add(span));
      // A refusal because of a value has status 400.
      for (const [span, reason] of refused) {
        if ((reason as Error).cause === 400) refusedForGood.set(span, reason);
        else storageError ??= reason;
      }
      // When nothing of a group gets in and no value was the reason, the storage is down.
      storageDown = refused.size === ours.length && !ours.some((span) => refusedForGood.has(span));
      stored.push(...ours.filter((span) => !refused.has(span)));
      await Promise.all([...claimed].map((span) => (refused.has(span) ? releaseClaim(seenKeyOf(span)) : extendClaim(seenKeyOf(span), SEEN_SPAN_TTL_SECONDS))));
    } catch (error) {
      await Promise.all([...claimed].map((span) => releaseClaim(seenKeyOf(span))));
      storageError ??= error;
      storageDown = true;
    }
  };
  // One group after another: every span adds to the same project counters, so groups side by side would only collide.
  for (let start = 0; start < pending.length && !storageDown; start += MAX_SPANS_PER_WRITE) {
    await storeTogether(pending.slice(start, start + MAX_SPANS_PER_WRITE));
  }
  // Evaluations and failed-run alerts run in the background on spans that are already stored.
  // Each job is billed as several queue executions, so projects known to have no evaluators only queue errors.
  // This also runs before a 503: spans stored so far are skipped as duplicates on the retry, so their
  // follow-up work must be queued now.
  const queueFollowUps = () => {
    const evaluatorsMayExist = project.hasOnlineEvaluators !== false && !noEvaluatorsCache.get(String(projectDocId));
    // A step inside the run that came without its text has nothing to grade: a check would read it as an empty answer.
    const canGrade = (span: SpanEvent) => span.spanType === "run_end" || (span.metadata as Record<string, unknown>).contentRecorded !== false;
    const followUps = stored.filter((span) => span.spanType === "error" || (evaluatorsMayExist && canGrade(span)));
    if (followUps.length > 0) after(async () => {
      let failed = 0;
      let lastError: unknown;
      for (let start = 0; start < followUps.length; start += QUEUE_SEND_CONCURRENCY) {
        const results = await Promise.allSettled(followUps.slice(start, start + QUEUE_SEND_CONCURRENCY).map(queueFollowUp));
        for (const result of results) if (result.status === "rejected") { failed++; lastError = result.reason; }
      }
      if (failed > 0) await reportHandledError(`POST /api/otel follow-up queue (${failed} of ${followUps.length} spans)`, lastError);
    });
  };
  // Only stored spans count against the plan: duplicates, dropped spans and spans the retry will resend are given back.
  await refundPlanUsage(project, requestedSpanCount - stored.length, countedAt, reserved);
  // A request that was cut off leaves claims behind, so only a span whose claim says it is saved is answered as saved.
  const unfinished = storageError === undefined && (await getStrings(storedElsewhere)).some((value) => value !== "1");
  if (storageError !== undefined || unfinished || refusedForGood.size > 0) {
    // A step this request did not get to can be saved by an earlier one.
    const unsure = pending.filter((span) => !usageSaved.has(span));
    const marks = await getStrings(unsure.flatMap((span) => [seenKeyOf(span), progressKeyOf(span)]));
    const missing = new Set(unsure.filter((_, index) => !marks[index * 2] && !marks[index * 2 + 1]));
    await Promise.all([...callsByTrace].map(async ([traceId, calls]) => {
      const spanIds = new Set([...calls].filter(([, { step }]) => missing.has(step)).map(([spanId]) => spanId));
      if (spanIds.size === 0) return;
      await updateString(callsKeyOf(traceId), REPORTED_CALLS_TTL_SECONDS, (state) => forgetSteps(state, spanIds))
        .catch((error) => console.error("Steps that were not stored could not be forgotten:", error));
    }));
  }
  queueFollowUps();
  if (storageError !== undefined || unfinished) {
    // Lets the retry in, which a big export would otherwise be refused because of its own first attempt.
    if (everyStepHasTime) await claimOnce(paidKey, PAID_RETRY_TTL_SECONDS)
      .catch((error) => console.error("The retry of a failed export counts toward the limit again:", error));
    if (!unfinished) await reportHandledError("POST /api/otel span storage", storageError);
    return Response.json(
      { error: "Span storage is temporarily unavailable. Retry this export.", code: "storage_unavailable" },
      { status: 503, headers: { "Retry-After": "5" } },
    );
  }

  if (refusedForGood.size > 0) await reportHandledError("POST /api/otel refused value", refusedForGood.values().next().value);
  // A 503 would make the exporter send the whole export again, and these steps would be refused every time.
  const rejected = dropped + refusedForGood.size;
  const errorMessage = `${rejected} ${rejected === 1 ? "span was" : "spans were"} not saved. ${dropped > 0
    ? "A span needs a traceId, a spanId and values that are not nested too deeply."
    : "A value in it cannot be stored."} Sending it again unchanged will not help.`;

  if (isProtobuf) {
    return new Response(encodeTracesResponse(rejected, errorMessage) as BodyInit, {
      status: 200,
      headers: { "content-type": "application/x-protobuf", "X-RateLimit-Remaining": String(quota.remaining) },
    });
  }
  return Response.json(
    { ok: true, accepted: pending.length - refusedForGood.size, failed: rejected, ...(rejected > 0 ? { partialSuccess: { rejectedSpans: rejected, errorMessage } } : {}) },
    { status: 202, headers: { "X-RateLimit-Remaining": String(quota.remaining) } },
  );
}

// ─── GET handler for health check ─────────────────────────────────
export const POST = withRequestId(handlePost);

export async function GET() {
  return Response.json({
    ok: true,
    endpoint: "otel",
    version: "0.1.0",
    format: "otlp-http-json",
  });
}
