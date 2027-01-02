import { errorName } from "../cause";
import {
  UncoilClient,
  currentTraceContext,
  defaultClient,
  currentRunId,
  integrationPayload,
  type SpanData,
} from "../index";
import { createId } from "../id";
import { ignoreRejection } from "../callback";
import { clock, msSince } from "../clock";
import { causeStepId, nextMoment, readableError } from "../cause";
import type { GuardStep } from "../guard";
import { stepOpened } from "../unfinished";
import { holdBack, mapToolArguments, saysOff, stripSpanContent, withErrorCode, type SpanPart } from "../privacy";
import { isUnrecorded } from "../unrecorded";

export type IntegrationOptions = {
  client?: UncoilClient;
  name?: string;
  captureInput?: boolean;
  captureOutput?: boolean;
  /** With false, no message text is sent for these calls. In `init()` it covers everything the SDK sends, also from `traceAgent`. */
  captureContent?: boolean;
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

/** The client that records a call made here with these options. */
export function clientFor(options: IntegrationOptions, context: { client?: UncoilClient } | undefined = currentTraceContext()): UncoilClient {
  return options.client ?? context?.client ?? defaultClient();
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
    /** Nothing is sent: a tracing processor sends this call, or the integration only reads the usage and cost from here. */
    unsent?: boolean;
    /** When the step began, for frameworks that only report it later. */
    startedAt?: number;
  },
) {
  const context = scope?.context ?? currentTraceContext(),
    inheritedRun = currentRunId();
  const implicit = !scope && inheritedRun === "unknown";
  const runId = scope?.runId ?? (implicit ? createId() : inheritedRun);
  const id = scope?.spanId ?? createId(),
    rootId = implicit ? createId() : undefined;
  const client = clientFor(options, context);
  // Calls observed before they run (no scope) are checked by the run's guard first; a stop throws before the call.
  // Model and tool steps reported by a framework's callbacks (scoped) are checked and counted the same way; the
  // enclosing agent, trace and chain spans are not steps.
  const unsent = scope?.unsent || isUnrecorded();
  const countsAsStep = !isUnrecorded() && (!scope || (!scope.root && !scope.ownGuard && (scope.type === "llm_call" || scope.type === "tool_call")));
  let guard = countsAsStep ? context?.guard : undefined;
  const scopedTool = scope?.type === "tool_call";
  const guardStep: GuardStep = {
    name: provider === "tool" ? model : (scopedTool && scope.name) || `${provider}.${model || "call"}`,
    type: provider === "tool" || scopedTool ? "tool" : "llm", input, lateInput: scope?.lateInput, agent: context?.agent,
  };
  let reserved = 0, checked = false;
  try {
    if (guard) {
      reserved = guard.beforeStep(guardStep);
      checked = true;
    }
  } catch (stop) {
    if (!scope?.reportOnly) throw stop;
  }
  const start = scope?.startedAt ?? Date.now();
  const begun = clock() - (scope?.startedAt === undefined ? 0 : Date.now() - start);
  const startMoment = nextMoment();
  let ended = false;
  const data: SpanData = {
    runId,
    spanId: id,
    parentSpanId: scope?.parentSpanId ?? rootId ?? (scope?.root ? undefined : context?.spanId),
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
      const sent = held.size && !client.captureAllText ? holdBack(value, held) : value;
      void client.ingest(saysOff(options.captureContent) ? stripSpanContent(sent) : sent).catch(() => {});
    } catch {
      /* Telemetry cannot change application behavior. */
    }
  };
  const closed = unsent ? undefined : stepOpened(id, start, () => data, client);
  /** The cost and tokens that the guard has for this step. */
  let counted: { cost: number; tokens: number } | undefined;
  /** How the call ended, for a tracing processor that sends it. */
  const outcome: { error?: unknown; cancelled?: boolean } = {};
  /**
   * Tell the run's guard what this step cost. `also` is the data of a second record of the same call, which can know more.
   * When this runs again, only what came on top is added.
   */
  const count = (result: { output?: unknown; error?: unknown; vagueError?: boolean }, also?: SpanData) => {
    if (!guard) return;
    const most = (key: "costUsd" | "inputTokens" | "outputTokens") => {
      const values = [data[key], also?.[key]].filter((value): value is number => typeof value === "number");
      return values.length ? Math.max(...values) : undefined;
    };
    const costUsd = most("costUsd"), inputTokens = most("inputTokens"), outputTokens = most("outputTokens");
    const before = counted;
    counted = { cost: Math.max(before?.cost ?? 0, costUsd ?? 0), tokens: Math.max(before?.tokens ?? 0, (inputTokens ?? 0) + (outputTokens ?? 0)) };
    if (before) guard.addSpend(counted.cost - before.cost, counted.tokens - before.tokens, counted.cost);
    else guard.afterStep(guardStep, { costUsd, inputTokens, outputTokens, ...result, shownError: held.has("error") && !client.captureAllText ? data.errorType : undefined }, reserved);
  };
  return {
    id,
    outcome,
    count,
    /** Another observation of the same call tells the guard about it. */
    leaveGuard() {
      if (checked) guard?.forget(guardStep, reserved);
      guard = undefined;
    },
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
    /** Whether this part is kept back. */
    keeps(part: SpanPart) {
      return held.has(part) && !client.captureAllText;
    },
    /** Send this part again, because older versions sent the same text in another way. */
    release(part: SpanPart) {
      held.delete(part);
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
          const cost = ignoreRejection(options.calculateCost({
            provider,
            model: actualModel,
            inputTokens: data.inputTokens,
            outputTokens: data.outputTokens,
            usage: raw,
          }));
          if (Number.isFinite(cost) && cost >= 0) {
            data.costUsd = cost;
            data.metadata.costKnown = true;
          }
        } catch {
          data.metadata.costKnown = false;
        }
    },
    token() {
      data.ttftMs ??= msSince(begun);
    },
    /** `facts` are not recorded as such: the late input and whether the error hides its cause are for the run's guard, and `endedAt` is when the step ended if that was before now. */
    finish(output?: unknown, error?: unknown, cancelled = false, facts: { input?: unknown; vagueError?: boolean; endedAt?: number } = {}) {
      if (ended) return;
      ended = true;
      closed?.();
      // Whatever goes wrong while the call is described, the app gets its own result or error.
      try { describe(output, error, cancelled, facts); } catch { /* this step is not recorded */ }
    },
  };
  function describe(output: unknown, thrown: unknown, cancelled: boolean, facts: { input?: unknown; vagueError?: boolean; endedAt?: number }) {
    const error = readableError(thrown);
    data.latencyMs = facts.endedAt === undefined ? msSince(begun) : Math.max(0, facts.endedAt - start);
    data.output =
      options.captureOutput === false ? "[not captured]" : (output ?? "");
    if (error !== undefined || cancelled) {
      data.errorType = cancelled
        ? "AbortError"
        : errorName(error);
      data.errorMessage = integrationPayload(
        cancelled
          ? "Stream cancelled before completion"
          : (errorField(error, "message") ?? String(error)),
        { cut: false },
      );
    }
    const causeId = causeStepId(thrown, data.spanId!, startMoment);
    data.metadata = { ...withErrorCode(data.metadata, error), cancelled, ...(causeId ? { causeStepId: causeId } : {}) };
    if (options.captureOutput === false && Array.isArray(data.metadata.toolCalls)) data.metadata.toolCalls = mapToolArguments(data.metadata.toolCalls, () => undefined);
    if (facts.input !== undefined) guardStep.input = facts.input;
    if (scope?.reportOnly && error === undefined && !cancelled) guard?.noteOutran(guardStep.type);
    count({ output, error: error ?? (cancelled ? new Error("cancelled") : undefined), vagueError: facts.vagueError });
    Object.assign(outcome, { error, cancelled });
    if (unsent) return;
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
  }
}
export type Observation = ReturnType<typeof observation>;
