import type { SpanPayload } from "./ingest-payload.ts";

/**
 * True when a failed `orchestrate()` try is certain to be followed by another step: the SDK said it will retry, or a
 * model is left in the chain. The answer is what a run that stops here never sends.
 */
export function anotherTryFollows({ metadata }: Pick<SpanPayload, "metadata">): boolean {
  if (metadata?.orchestrationError !== true) return false;
  if (metadata.orchestrationWillRetry === true) return true;
  const policy = readPolicy(metadata);
  if (!policy) return false;
  const models = [metadata.orchestrationOriginalModel, ...policy.fallbackChain.filter((model) => model !== metadata.orchestrationOriginalModel)];
  // The last place, because a model listed twice is tried twice.
  const place = models.lastIndexOf(metadata.orchestrationModel);
  return place !== -1 && place < models.length - 1;
}

/**
 * SDKs up to 0.8 sent the last failed try of every model in `orchestrate()` as an `error` step, also when a fallback
 * model came next, and an `error` step ends the run as failed. Such a try is stored as the ordinary failed model call
 * it was. Its error text is only in the output, which the caller masks. With an enforced cost cap the next model may be
 * refused, and those SDKs do not say so with an error, so these steps are left alone.
 *
 * Those SDKs also stamped a try when it ended, so every try that another one follows gets the time it started.
 */
export function withoutFalseRunFailure(payload: SpanPayload): SpanPayload {
  if (payload.errorType || !anotherTryFollows(payload)) return payload;
  const next = { ...payload, createdAt: startOfTry(payload) };
  if (payload.spanType !== "error") return next;
  const policy = readPolicy(payload.metadata);
  if (!policy) return payload;
  const capped = [policy.maxCostPerRun, policy.maxCostPerDay, policy.maxCostPerUserPerDay].some((cap) => cap !== undefined && cap !== null);
  if (policy.enforcementMode === "enforce" && capped) return payload;
  return { ...next, spanType: "llm_call", errorType: "Error" };
}

/**
 * One millisecond is added because a model call recorded inside the try can carry the same stamp, and only a step that
 * starts once the try has ended counts as the next one. A duration that would put the start before 1970 is not a real one.
 */
function startOfTry({ createdAt, latencyMs }: SpanPayload) {
  const startedAt = Date.parse(createdAt) - latencyMs + 1;
  return startedAt > 0 ? new Date(startedAt).toISOString() : createdAt;
}

type Policy = { enforcementMode?: unknown; fallbackChain: unknown[]; maxCostPerRun?: unknown; maxCostPerDay?: unknown; maxCostPerUserPerDay?: unknown };

function readPolicy(metadata: SpanPayload["metadata"]): Policy | undefined {
  if (typeof metadata?.orchestrationPolicy !== "string") return undefined;
  try {
    const policy = JSON.parse(metadata.orchestrationPolicy) as Policy | null;
    return policy && Array.isArray(policy.fallbackChain) ? policy : undefined;
  } catch {
    return undefined;
  }
}
