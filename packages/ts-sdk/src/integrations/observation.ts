import {
  UncoilClient,
  currentTraceContext,
  defaultClient,
  currentRunId,
  integrationPayload,
  type SpanData,
} from "../index";
import type { GuardStep } from "../guard";
import { holdBack, mapToolArguments, withErrorCode, type SpanPart } from "../privacy";
/** Web Crypto is available on Node 19+, edge runtimes and Workers, so no Node-only import is needed. */
function randomUUID(): string {
  return globalThis.crypto.randomUUID();
}

export type IntegrationOptions = {
  client?: UncoilClient;
  name?: string;
  captureInput?: boolean;
  captureOutput?: boolean;
  calculateCost?: (usage: {
    provider: string;
    model: string;
    inputTokens: number;
    outputTokens: number;
    usage: Record<string, unknown>;
  }) => number;
};
/** Read `name` or `message` from an Error or a plain error-shaped object, so serialized provider errors do not become "[object Object]". */
export function errorField(error: unknown, key: "name" | "message"): string | undefined {
  if (error === null || typeof error !== "object") return undefined;
  const value = (error as Record<string, unknown>)[key];
  return typeof value === "string" && value ? value : undefined;
}

export function observation(
  provider: string,
  model: string,
  input: unknown,
  options: IntegrationOptions,
  scope?: {
    runId: string;
    parentSpanId?: string;
    spanId?: string;
    root?: boolean;
    type?: string;
    name?: string;
    /** The framework drops errors thrown by its tracing hooks, so a guard stop is noted here instead of thrown. */
    reportOnly?: boolean;
    /** The framework fills in the input after the step has started; `finish` takes it. */
    lateInput?: boolean;
    /** The trace this step belongs to, for frameworks whose callbacks may run outside it. */
    context?: ReturnType<typeof currentTraceContext>;
    /** The integration checks and counts this step with the guard itself. */
    ownGuard?: boolean;
    /** When the step began, for frameworks that only report it later. */
    startedAt?: number;
  },
) {
  const context = scope?.context ?? currentTraceContext(),
    inheritedRun = currentRunId();
  const implicit = !scope && inheritedRun === "unknown";
  const runId = scope?.runId ?? (implicit ? randomUUID() : inheritedRun);
  const id = scope?.spanId ?? randomUUID(),
    rootId = implicit ? randomUUID() : undefined;
  const client = options.client ?? context?.client ?? defaultClient();
  // Calls observed before they run (no scope) are checked by the run's guard first; a stop throws before the call.
  // Model and tool steps reported by a framework's callbacks (scoped) are checked and counted the same way; the
  // enclosing agent, trace and chain spans are not steps.
  const countsAsStep = !scope || (!scope.root && !scope.ownGuard && (scope.type === "llm_call" || scope.type === "tool_call"));
  const guard = countsAsStep ? context?.guard : undefined;
  const scopedTool = scope?.type === "tool_call";
  const guardStep: GuardStep = {
    name: provider === "tool" ? model : (scopedTool && scope.name) || `${provider}.${model || "call"}`,
    type: provider === "tool" || scopedTool ? "tool" : "llm", input, lateInput: scope?.lateInput,
  };
  let reserved = 0;
  try {
    if (guard) reserved = guard.beforeStep(guardStep);
  } catch (stop) {
    if (!scope?.reportOnly) throw stop;
  }
  const start = scope?.startedAt ?? Date.now();
  let ended = false;
  const data: SpanData = {
    runId,
    spanId: id,
    parentSpanId: scope?.parentSpanId ?? rootId ?? context?.spanId,
    spanType: scope?.type ?? "llm_call",
    toolName: scope?.name ?? `${provider}.${model || "call"}`,
    modelId: model,
    traceName: context?.traceName ?? options.name ?? provider,
    input: options.captureInput === false ? "[not captured]" : input,
    metadata: { provider, costKnown: false },
    createdAt: new Date(start).toISOString(),
  };
  const held = new Set<SpanPart>();
  const safeSend = (value: SpanData) => {
    try {
      void client.ingest(held.size && !client.captureAllText ? holdBack(value, held) : value).catch(() => {});
    } catch {
      /* Telemetry cannot change application behavior. */
    }
  };
  return {
    id,
    runId,
    data,
    started: start,
    /** Whether the client sends everything, with `captureAllText`. */
    allText: Boolean(client.captureAllText),
    /**
     * Send these parts (all of them if none are named) only with `captureAllText` on. For text that older versions did
     * not send, so that an update alone never sends more of what an app handles.
     */
    hold(...parts: SpanPart[]) {
      for (const part of parts.length ? parts : (["input", "output", "error"] as const)) held.add(part);
    },
    usage(raw: Record<string, unknown> = {}, actualModel = model) {
      data.modelId = actualModel;
      data.inputTokens = Number(raw.input_tokens ?? raw.prompt_tokens ?? 0);
      // Claude reports cached tokens beside input_tokens, not inside it.
      if (provider === "anthropic" || provider === "claude-agent-sdk") data.inputTokens += Number(raw.cache_creation_input_tokens ?? 0) + Number(raw.cache_read_input_tokens ?? 0);
      data.outputTokens = Number(
        raw.output_tokens ?? raw.completion_tokens ?? 0,
      );
      data.metadata = { ...data.metadata, usage: raw };
      if (options.calculateCost)
        try {
          const cost = options.calculateCost({
            provider,
            model: actualModel,
            inputTokens: data.inputTokens,
            outputTokens: data.outputTokens,
            usage: raw,
          });
          if (Number.isFinite(cost) && cost >= 0) {
            data.costUsd = cost;
            data.metadata.costKnown = true;
          }
        } catch {
          data.metadata.costKnown = false;
        }
    },
    token() {
      data.ttftMs ??= Date.now() - start;
    },
    /** `facts` are not recorded as such: the late input and whether the error hides its cause are for the run's guard, and `endedAt` is when the step ended if that was before now. */
    finish(output?: unknown, error?: unknown, cancelled = false, facts: { input?: unknown; vagueError?: boolean; endedAt?: number } = {}) {
      if (ended) return;
      ended = true;
      data.latencyMs = (facts.endedAt ?? Date.now()) - start;
      data.output =
        options.captureOutput === false ? "[not captured]" : (output ?? "");
      if (error !== undefined || cancelled) {
        data.errorType = cancelled
          ? "AbortError"
          : errorField(error, "name") ?? "Error";
        data.errorMessage = integrationPayload(
          cancelled
            ? "Stream cancelled before completion"
            : (errorField(error, "message") ?? String(error)),
        );
      }
      data.metadata = { ...withErrorCode(data.metadata, error), cancelled };
      if (options.captureOutput === false && Array.isArray(data.metadata.toolCalls)) data.metadata.toolCalls = mapToolArguments(data.metadata.toolCalls, () => undefined);
      if (facts.input !== undefined) guardStep.input = facts.input;
      if (scope?.reportOnly && error === undefined && !cancelled) guard?.noteOutran(guardStep.type);
      guard?.afterStep(guardStep, {
        costUsd: data.costUsd, inputTokens: data.inputTokens, outputTokens: data.outputTokens, output,
        error: error ?? (cancelled ? new Error("cancelled") : undefined), vagueError: facts.vagueError,
        shownError: held.has("error") && !client.captureAllText ? data.errorType : undefined,
      }, reserved);
      if (scope?.root) data.spanType = data.errorType ? "error" : "run_end";
      safeSend(data);
      if (implicit)
        safeSend({
          runId,
          spanId: rootId,
          spanType: data.errorType ? "error" : "run_end",
          toolName: options.name ?? provider,
          traceName: data.traceName,
          input: data.input,
          output: data.output,
          latencyMs: data.latencyMs,
          createdAt: data.createdAt,
          metadata: { provider, implicitRoot: true },
          ...(data.errorType
            ? { errorType: data.errorType, errorMessage: data.errorMessage }
            : {}),
        });
    },
  };
}
export type Observation = ReturnType<typeof observation>;
