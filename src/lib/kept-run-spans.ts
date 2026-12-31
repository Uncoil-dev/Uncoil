import { cacheTokensFrom, resolveCost, withCostSource } from "convex/modelPricing";
import type { KeptRun, KeptStep } from "@/lib/kept-run";
import { currentListPrices, withLivePrice } from "@/lib/live-prices";
import { encodedLimit, redactErrorText, redactPayload } from "@/lib/redaction";
import type { SpanEvent } from "@/lib/span-pipeline";

export const KEPT_RUN_TAG = "uploaded-log";
const SPAN_TYPES: Record<KeptStep["kind"], string> = { llm: "llm_call", tool: "tool_call", retrieval: "retrieval", agent: "internal", other: "internal" };

/**
 * The steps of a kept log as a finished run, which ends when the person kept it so it opens at the top of the list. The time in the log
 * stays in the metadata. The run failed when its last step did; an earlier failure is one the agent carried on from.
 */
export function keptRunSpans(run: KeptRun, projectId: string): SpanEvent[] {
  const encoded = encodedLimit();
  const mask = (text: string | undefined) => (text ? redactPayload(text, undefined, encoded) : "");
  const totalMs = Math.max(...run.steps.map((step) => step.atMs + step.durationMs), run.steps.length);
  const startMs = run.keptAt - totalMs;
  const rootId = `${run.id}_run`;
  const last = run.steps[run.steps.length - 1];
  const shared = {
    runId: run.id, projectId, projectDocId: projectId, sessionId: "", endUserId: "", environment: "", release: "", tags: [KEPT_RUN_TAG], traceName: "Uploaded log",
    ttftMs: 0, retryCount: 0, isStreamChunk: false, streamSequence: 0, streamFinal: true, payloadFormat: "text", stackTrace: "", timedOut: false, timeoutMs: 0,
  };
  const failure = (step: KeptStep | undefined) => (step?.failed ? { errorType: "error", errorMessage: redactErrorText(mask(step.error) || "Failed", encoded) } : { errorType: "", errorMessage: "" });
  const root: SpanEvent = {
    ...shared, spanId: rootId, parentSpanId: "", spanType: last.failed ? "error" : "run_end", toolName: "Uploaded log", modelId: "",
    input: mask(run.steps.find((step) => step.input)?.input), output: mask(last.output ?? last.error), latencyMs: totalMs, costUsd: 0, inputTokens: 0, outputTokens: 0,
    ...failure(last), metadata: { source: KEPT_RUN_TAG, loggedAt: run.loggedAt, stepsLeftOut: run.leftOut || undefined }, createdAt: new Date(startMs).toISOString(),
  };
  const steps = run.steps.map((step, index): SpanEvent => {
    const spanType = SPAN_TYPES[step.kind];
    const modelId = step.model ?? "";
    // Stored input counts include the cached part of the prompt.
    const inputTokens = (step.inputTokens ?? 0) + (step.cacheReadTokens ?? 0) + (step.cacheWriteTokens ?? 0);
    const outputTokens = step.outputTokens ?? 0;
    const createdAt = new Date(startMs + step.atMs).toISOString();
    const metadata = { source: KEPT_RUN_TAG, cacheReadTokens: step.cacheReadTokens, cacheWriteTokens: step.cacheWriteTokens, ...(step.input || step.output ? {} : { contentRecorded: false }) };
    const listed = resolveCost(undefined, modelId, inputTokens, outputTokens, undefined, currentListPrices(createdAt), false, cacheTokensFrom(metadata), spanType === "llm_call");
    const cost = withLivePrice(listed, { spanType, modelId, inputTokens, outputTokens, metadata });
    return {
      ...shared, spanId: `${run.id}_${index + 1}`, parentSpanId: rootId, spanType, toolName: spanType === "llm_call" && modelId ? "" : mask(step.name), modelId,
      input: mask(step.input), output: mask(step.output ?? step.error), latencyMs: step.durationMs, costUsd: cost.costUsd, inputTokens, outputTokens,
      ...failure(step), metadata: withCostSource(metadata, cost.source), createdAt,
    };
  });
  return [root, ...steps];
}
