/**
 * Self-tracing for the model calls this app makes with raw fetch(). One trace per user-visible operation, with one
 * llm_call step per provider request (first try, retry or fallback). Only metadata leaves the app: model, token counts,
 * latency and outcome. Prompts, answers, keys and headers are never sent. Every telemetry problem is swallowed, so a
 * provider result is never changed by tracing.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { meterRequest } from "./ai-meter.ts";
import { UncoilClient, type SpanData } from "@uncoil.dev/sdk";

/** Token counts and cost as the provider reported them. A missing count means the provider did not report it. */
export type Usage = { inputTokens?: number; outputTokens?: number; costUsd?: number; model?: string };
export type AttemptRole = "first" | "retry" | "fallback";
export type CallInfo = { provider: string; model: string; operation?: string; role?: AttemptRole; attempt?: number; streaming?: boolean; keySource?: "server" | "project" };
/** What a provider request produced. `failure` names a provider-side problem; the value is returned to the caller unchanged. */
export type ProviderOutcome<T> = { value: T; usage: Usage | null; status?: number; failure?: string; cutShort?: boolean };
type Sink = { ingest(span: SpanData): unknown };
type Operation = { runId: string; spanId: string; name: string };

const operations = new AsyncLocalStorage<Operation>();
let sink: Sink | null | undefined;

function count(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.round(value) : undefined;
}
function dollars(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}
function text(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

type OpenAiShape = { model?: unknown; usage?: { prompt_tokens?: unknown; completion_tokens?: unknown; input_tokens?: unknown; output_tokens?: unknown; cost?: unknown } | null };
/** OpenAI-compatible usage: chat completions report prompt/completion tokens, the Responses API input/output tokens. Some gateways add `usage.cost` in USD. */
export function openAiUsage(data: unknown): Usage {
  const body = (data ?? {}) as OpenAiShape;
  const usage = body.usage ?? {};
  return { inputTokens: count(usage.prompt_tokens ?? usage.input_tokens), outputTokens: count(usage.completion_tokens ?? usage.output_tokens), costUsd: dollars(usage.cost), model: text(body.model) };
}

/** Anthropic Messages usage: input_tokens and output_tokens. */
export function anthropicUsage(data: unknown): Usage {
  const body = (data ?? {}) as { model?: unknown; usage?: { input_tokens?: unknown; output_tokens?: unknown } | null };
  return { inputTokens: count(body.usage?.input_tokens), outputTokens: count(body.usage?.output_tokens), model: text(body.model) };
}

function merge(into: Usage, next: Usage): Usage {
  return { inputTokens: next.inputTokens ?? into.inputTokens, outputTokens: next.outputTokens ?? into.outputTokens, costUsd: next.costUsd ?? into.costUsd, model: next.model ?? into.model };
}

/**
 * Folds one parsed stream event into the usage so far. OpenAI-compatible streams carry usage on the last chunk (with
 * stream_options.include_usage); Anthropic sends input tokens on message_start and the running output count on message_delta.
 */
export function streamUsage(into: Usage, event: unknown): Usage {
  const data = (event ?? {}) as { type?: unknown; message?: unknown; usage?: { input_tokens?: unknown; output_tokens?: unknown } | null; model?: unknown };
  if (data.type === "message_start") return merge(into, anthropicUsage(data.message));
  if (data.type === "message_delta") return merge(into, { inputTokens: count(data.usage?.input_tokens), outputTokens: count(data.usage?.output_tokens) });
  return merge(into, openAiUsage(data));
}

export function hasUsage(usage: Usage | null | undefined): usage is Usage {
  return Boolean(usage && (usage.inputTokens !== undefined || usage.outputTokens !== undefined));
}

/** The one Uncoil client for this server, made on first use. No key, a bad setup or UNCOIL_SELF_TRACING=off means no tracing. */
function client(): Sink | null {
  if (sink !== undefined) return sink;
  sink = null;
  const apiKey = (process.env.UNCOIL_API_KEY ?? "").trim();
  if (!apiKey || process.env.UNCOIL_SELF_TRACING === "off") return sink;
  try {
    sink = new UncoilClient({ apiKey, environment: process.env.UNCOIL_ENVIRONMENT || process.env.NODE_ENV });
  } catch {
    sink = null;
  }
  return sink ?? null;
}

/** Tests swap in a recorder; `undefined` goes back to the real client. */
export function setTraceSinkForTests(next: Sink | null | undefined) {
  sink = next;
}

function send(span: SpanData) {
  try {
    const sent = client()?.ingest(span);
    if (sent instanceof Promise) sent.catch(() => {});
  } catch {
    // Telemetry must never change what the user gets.
  }
}

function errorKind(error: unknown) {
  const name = error instanceof Error ? error.name : "";
  if (name === "TimeoutError") return "timeout";
  if (name === "AbortError") return "cancelled";
  if (name === "SyntaxError") return "invalid_response";
  return "network";
}

/** Runs one user-visible operation as a trace. Inside another operation it simply joins that trace. */
export async function traceOperation<T>(name: string, fn: () => Promise<T>, metadata: Record<string, string | number | boolean> = {}): Promise<T> {
  if (operations.getStore() || !client()) return fn();
  const operation = { runId: randomUUID(), spanId: randomUUID(), name };
  const startedAt = Date.now();
  let failure: unknown;
  try {
    return await operations.run(operation, fn);
  } catch (error) {
    failure = error ?? new Error("Unknown error");
    throw error;
  } finally {
    send({
      spanType: failure ? "error" : "run_end", runId: operation.runId, spanId: operation.spanId, toolName: name, traceName: name,
      latencyMs: Date.now() - startedAt, createdAt: new Date(startedAt).toISOString(), metadata: { operation: name, ...metadata },
      ...(failure ? { errorType: errorKind(failure), errorMessage: "The operation stopped with an error." } : {}),
    });
  }
}

/** Runs one provider request and records exactly one llm_call step for it, whatever happens. */
export async function tracedProviderCall<T>(info: CallInfo, run: () => Promise<ProviderOutcome<T>>): Promise<T> {
  if (!operations.getStore() && client()) return traceOperation(info.operation ?? "Model call", () => tracedProviderCall(info, run));
  const operation = operations.getStore();
  // Requests on Uncoil's key count towards the operation's AI budget; a project's own key does not.
  const request = info.keySource === "project" ? run : () => meterRequest(info.model, run);
  if (!operation) return (await request()).value;
  const startedAt = Date.now();
  let outcome: ProviderOutcome<T> | undefined;
  let thrown: unknown;
  try {
    outcome = await request();
    return outcome.value;
  } catch (error) {
    thrown = error ?? new Error("Unknown error");
    throw error;
  } finally {
    const usage = outcome?.usage ?? null;
    const known = hasUsage(usage);
    const failure = thrown === undefined ? outcome?.failure : errorKind(thrown);
    const attempt = info.attempt ?? 1;
    send({
      spanType: "llm_call", runId: operation.runId, spanId: randomUUID(), parentSpanId: operation.spanId, traceName: operation.name,
      toolName: `${info.provider} model call`, modelId: usage?.model ?? info.model, latencyMs: Date.now() - startedAt, createdAt: new Date(startedAt).toISOString(),
      retryCount: attempt - 1,
      ...(known ? { inputTokens: usage.inputTokens ?? 0, outputTokens: usage.outputTokens ?? 0 } : {}),
      ...(usage?.costUsd !== undefined ? { costUsd: usage.costUsd } : {}),
      metadata: {
        provider: info.provider, requestedModel: info.model, attempt, role: info.role ?? "first", streaming: Boolean(info.streaming),
        usage: known ? "reported" : "unavailable", costSource: usage?.costUsd !== undefined ? "provider" : "pricing", keySource: info.keySource ?? "server",
        ...(outcome?.status !== undefined ? { status: outcome.status } : {}),
      },
      ...(failure ? { errorType: `provider_${failure}`, errorMessage: `The ${info.provider} request failed (${failure}${outcome?.status ? `, ${outcome.status}` : ""}).` } : {}),
    });
  }
}

/** A non-streaming JSON request to a provider, traced with the given usage parser. A body that is not JSON throws as before. */
export function tracedJsonRequest<T>(info: CallInfo & { usage: (data: unknown) => Usage }, request: () => Promise<Response>) {
  return tracedProviderCall(info, async () => {
    const response = await request();
    const data = await response.json() as T;
    return { value: { response, data }, usage: info.usage(data), status: response.status, failure: response.ok ? undefined : `http_${response.status}` };
  });
}
