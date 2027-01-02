import { after, type NextRequest } from "next/server";
import { recordKeyUse } from "@/lib/api-key-last-used";
import { keyAccessError, pausedKeyResponse, tryAgainResponse } from "@/lib/api-key-auth";
import { reportHandledError } from "@/lib/crash-report";
import { api } from "convex/_generated/api";
import type { FunctionReturnType } from "convex/server";
import type { Id } from "convex/_generated/dataModel";

import { getConvexClient } from "@/lib/convex";
import { getWrongRegionApiKeyResponse, hashApiKey, isUncoilApiKey } from "@/lib/api-keys";
import { DEFAULT_REDACTION_RULES, encodedLimit, redactErrorText, redactPayload, redactRecord } from "@/lib/redaction";
import { planLimitResponse, recordRateLimitStrike, refundPlanUsage } from "@/lib/plan-limits-server";
import { FREE_MAX_SPAN_BYTES, ingestLimitPerMinute, trimOversizedSpan } from "@/lib/plan-limits";
import { claimOnce, consumeRateLimit, extendClaim, getStrings, releaseClaim, shareRunCost } from "@/lib/redis-cache";
import { apiKeyProjectCache, cachedProjectForKey, noEvaluatorsCache } from "@/lib/ingest-cache";
import { cacheTokensFrom, isFastMode, isOneModelCall, resolveCost, withCostSource } from "convex/modelPricing";
import { currentListPrices, withLivePrice } from "@/lib/live-prices";
import type { SpanEvent } from "@/lib/span-pipeline";
import { persistSpanInTurn } from "@/lib/span-groups";
import { queueFollowUp } from "@/lib/queue-follow-up";
import { withRequestId } from "@/lib/request-id";
import { parseWellFormed } from "@/lib/well-formed";
import { isUnfinishedNote, noteOnly, validatePayload } from "@/lib/ingest-payload";
import { anotherTryFollows, withoutFalseRunFailure } from "@/lib/orchestrate-tries";

const MAX_BODY_BYTES = 1024 * 1024;
const PAID_INGEST_LIMIT_PER_MINUTE = Number(process.env.UNCOIL_INGEST_LIMIT_PER_MINUTE ?? 6_000);

const PAYLOAD_TOO_LARGE_MESSAGE = "Payload too large. A request can be at most 1 MB; send fewer spans per request or shorter inputs and outputs.";
const INVALID_API_KEY_MESSAGE = "Invalid API key. Send it as 'Authorization: Bearer <key>'; create a key on the API keys page of your project dashboard.";
const WRONG_KEY_PREFIX_MESSAGE = "Invalid API key. Uncoil keys start with 'uncoil_sk_live_'; the value sent does not, so check that you copied the full key and not a key from another service.";
const EMPTY_BODY_MESSAGE = "Empty request body. Send one span as a JSON object, with 'Content-Type: application/json'.";
const INVALID_JSON_MESSAGE = "Invalid JSON body. The request body must be valid JSON; check for trailing commas or truncated content.";

function payloadTooLargeResponse() {
  return Response.json({ error: PAYLOAD_TOO_LARGE_MESSAGE, code: "payload_too_large", maxBytes: MAX_BODY_BYTES }, { status: 413 });
}

function jsonString(value: unknown) {
  if (value === undefined || value === null) return "";
  return typeof value === "string" ? value : JSON.stringify(value);
}

/** How long a stored span id is remembered for de-duplication. */
const SEEN_SPAN_TTL_SECONDS = 24 * 60 * 60;

/** A claim taken before storage lapses this fast, so a request killed mid-store does not block the retry for a day. */
const PENDING_SPAN_TTL_SECONDS = 60;
/** Value of a claim whose span is not saved yet; `extendClaim` replaces it with "1". */
const STORING = "storing";
/** How soon a client that was refused because the plan is used up may try again. */
const PLAN_LIMIT_RECHECK_SECONDS = 60;

/** The part a Claude Agent SDK step plays in its run's cost: the last step reports a total that includes the model calls. */
function runCostRole({ metadata, spanType, costUsd }: { metadata?: Record<string, unknown>; spanType: string; costUsd?: number | null }) {
  if (metadata?.provider !== "claude-agent-sdk") return null;
  if (spanType === "llm_call") return "step";
  return metadata.costKnown === true && (costUsd ?? 0) > 0 && spanType !== "tool_call" ? "total" : null;
}

function rateLimitHeaders(limit: number, quota: { remaining: number; retryAfterSeconds: number }) {
  return {
    "X-RateLimit-Limit": String(limit),
    "X-RateLimit-Remaining": String(quota.remaining),
    "X-RateLimit-Reset": String(quota.retryAfterSeconds),
  };
}

async function handlePost(request: NextRequest) {
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > MAX_BODY_BYTES) {
    return payloadTooLargeResponse();
  }

  const authHeader = request.headers.get("authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return Response.json({ error: INVALID_API_KEY_MESSAGE }, { status: 401 });
  }

  const apiKey = authHeader.slice(7).trim();
  if (!isUncoilApiKey(apiKey)) {
    return Response.json({ error: apiKey ? WRONG_KEY_PREFIX_MESSAGE : INVALID_API_KEY_MESSAGE }, { status: 401 });
  }
  const wrongRegion = getWrongRegionApiKeyResponse(apiKey);
  if (wrongRegion) return wrongRegion;

  let body: Record<string, unknown>;
  let bodyBytes = 0;
  try {
    const rawBody = await request.text();
    bodyBytes = new TextEncoder().encode(rawBody).byteLength;
    if (bodyBytes > MAX_BODY_BYTES) {
      return payloadTooLargeResponse();
    }
    if (rawBody.trim() === "") {
      return Response.json({ error: EMPTY_BODY_MESSAGE }, { status: 422 });
    }
    body = parseWellFormed(rawBody) as Record<string, unknown>;
  } catch {
    return Response.json({ error: INVALID_JSON_MESSAGE }, { status: 422 });
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return Response.json({ error: "Request body must be a JSON object describing one span" }, { status: 422 });
  }

  // Read before validation, which keeps only the first 100 metadata keys.
  const costUnknown = body.costUsd === null || (body.metadata as { costUnknown?: unknown } | null | undefined)?.costUnknown === true;
  const validation = validatePayload(body);
  if (!validation.ok) {
    return Response.json({ error: validation.error }, { status: 422 });
  }
  const isNote = isUnfinishedNote(validation.payload);
  // A note that a step is still open is not a step, so it does not use up the plan.
  const billedSpans = isNote ? 0 : 1;
  let payload = isNote ? noteOnly(validation.payload) : withoutFalseRunFailure(validation.payload);
  // Read before trimming and masking, which can change the policy text this depends on.
  const nextTryExpected = anotherTryFollows(payload);

  const convex = getConvexClient();
  const apiKeyHash = hashApiKey(apiKey);
  // Valid keys are remembered for 30 seconds, so a deleted key can keep working for up to 30 seconds.
  let project: FunctionReturnType<typeof api.projects.getProjectByApiKey>;
  try {
    project = await cachedProjectForKey<FunctionReturnType<typeof api.projects.getProjectByApiKey>>(apiKeyProjectCache, apiKeyHash, () =>
      convex.query(api.projects.getProjectByApiKey, { apiKeyHash }),
    );
  } catch (error) {
    await reportHandledError("POST /api/ingest key lookup", error);
    return tryAgainResponse("Uncoil could not check the API key right now. Retry this span.");
  }

  if (!project) {
    const paused = await pausedKeyResponse(apiKeyHash);
    if (paused) return paused;
    return Response.json({ error: INVALID_API_KEY_MESSAGE }, { status: 401 });
  }

  const denied = keyAccessError(project, "send");
  if (denied) return denied;

  const ingestLimit = ingestLimitPerMinute(project.planTier, PAID_INGEST_LIMIT_PER_MINUTE);
  let quota: { allowed: boolean; remaining: number; retryAfterSeconds: number };
  try {
    quota = await consumeRateLimit(`ingest:${project._id}`, 1, ingestLimit, 60);
  } catch (error) {
    if (process.env.NODE_ENV === "production") {
      return tryAgainResponse("Ingestion quota service unavailable. Retry this span.");
    }
    console.warn("Ingestion quota service unavailable in development; accepting with a local fallback:", error);
    quota = {
      allowed: true,
      remaining: Math.max(0, ingestLimit - 1),
      retryAfterSeconds: 60,
    };
  }
  if (!quota.allowed) {
    await recordRateLimitStrike(project, hashApiKey(apiKey));
    return Response.json(
      { error: `Ingestion rate limit exceeded. Wait ${quota.retryAfterSeconds} seconds before retrying, and batch or sample spans to stay under your plan limit.`, code: "rate_limit_exceeded", retryAfterSeconds: quota.retryAfterSeconds },
      { status: 429, headers: { "Retry-After": String(quota.retryAfterSeconds), ...rateLimitHeaders(ingestLimit, { ...quota, remaining: 0 }) } },
    );
  }

  const countedAt = new Date();
  const reserved = { day: false, month: false };
  const overPlanLimit = await planLimitResponse(project, billedSpans, countedAt, reserved);
  if (overPlanLimit) {
    // SDKs and coding agent plugins send nothing until Retry-After has passed. The reset can be weeks away, while an upgrade lifts
    // the limit at once, so they are asked to look again soon. `retryAfterSeconds` in the body still says when the limit resets.
    overPlanLimit.headers.set("Retry-After", String(Math.min(Number(overPlanLimit.headers.get("Retry-After")), PLAN_LIMIT_RECHECK_SECONDS)));
    return overPlanLimit;
  }

  // Free spans over the size cap are shortened, not refused, so a long prompt still shows up.
  if ((project.planTier ?? "free") === "free" && bodyBytes > FREE_MAX_SPAN_BYTES) {
    payload = trimOversizedSpan(payload).span;
  }

  const projectDocId = project._id as Id<"projects">;
  const now = Date.now();
  // A cost the SDK sent always wins. A step with tokens but no cost is priced from the project's own prices, then from
  // public list prices; a list-priced step is marked so the dashboard can say the figure is a list price.
  // A Claude Agent SDK call inside a run's total can send a zero with its own cost, if known, in turnCostUsd.
  const sentCost = payload.metadata?.costInRunTotal === true ? { costUsd: payload.metadata.turnCostUsd as number | undefined, known: payload.metadata.turnCostUsd === 0 } : { costUsd: payload.costUsd, known: payload.metadata?.costKnown === true };
  // A cost the SDK could not work out (NaN, infinite) is stored as unknown, unless tokens and a price can fill it in.
  const reportedCost = costUnknown && !sentCost.costUsd ? Number.NaN : sentCost.costUsd ?? undefined;
  const inputTokens = payload.inputTokens ?? Number(payload.metadata?.inputTokens ?? 0);
  const outputTokens = payload.outputTokens ?? Number(payload.metadata?.outputTokens ?? 0);
  const listed = resolveCost(reportedCost, payload.modelId, inputTokens, outputTokens, project.modelPrices, currentListPrices(payload.createdAt), sentCost.known, cacheTokensFrom(payload.metadata), isOneModelCall(payload), isFastMode(payload.metadata));
  const cost = withLivePrice(listed, { ...payload, inputTokens, outputTokens });
  payload.costUsd = cost.costUsd;
  // Token totals on a step that is not a model call and names no model usually repeat its child calls, so only a
  // broken cost makes such a step unknown.
  const totalsOnly = !payload.modelId && payload.spanType !== "llm_call" && (reportedCost === undefined || (Number.isFinite(reportedCost) && reportedCost >= 0));
  // The run's total already holds the cost of a Claude Agent SDK call that has no figure of its own.
  const inRunTotal = payload.metadata?.costInRunTotal === true && payload.metadata.turnCostUsd === undefined && !costUnknown;
  const source = (totalsOnly || inRunTotal) && cost.source === "unpriced" ? "none" : cost.source;
  if (payload.metadata || source === "list" || source === "unpriced") payload.metadata = withCostSource(payload.metadata ?? {}, source);
  const redactionEnabled = project.redactionEnabled !== false;
  const redactionRules = project.redactionRules?.length ? project.redactionRules : [...DEFAULT_REDACTION_RULES];

  // "Key last used" is rewritten at most once per interval; the write also confirms the key is still active.
  const keyUse = await recordKeyUse(
    project,
    now,
    () => convex.mutation(api.projects.markApiKeyUsed, { projectId: projectDocId, apiKeyHash, lastUsedAt: now }),
    () => apiKeyProjectCache.delete(apiKeyHash),
  );
  if (keyUse === "revoked") {
    await refundPlanUsage(project, billedSpans, countedAt, reserved);
    return Response.json({ error: INVALID_API_KEY_MESSAGE }, { status: 401 });
  }

  const encoded = encodedLimit();
  const cleanError = (text: string) => redactionEnabled && redactionRules.includes("api_key") ? redactErrorText(text, encoded) : text;
  const spanEvent: SpanEvent = {
        spanId: payload.spanId,
        runId: payload.runId,
        projectId: projectDocId,
        projectDocId,
        spanType: payload.spanType,
        input: redactionEnabled ? redactPayload(payload.input, redactionRules, encoded) : jsonString(payload.input),
        output: redactionEnabled ? redactPayload(payload.output, redactionRules, encoded) : jsonString(payload.output),
        attachments: redactionEnabled ? redactPayload(payload.attachments ?? [], redactionRules, encoded) : jsonString(payload.attachments ?? []),
        latencyMs: payload.latencyMs,
        costUsd: payload.costUsd ?? 0,
        modelId: payload.modelId ?? "",
        toolName: payload.toolName ?? "",
        metadata: redactionEnabled ? redactRecord(payload.metadata ?? {}, redactionRules, 0, encoded) : payload.metadata ?? {},
        parentSpanId: payload.parentSpanId ?? "",
        sessionId: payload.sessionId ?? "",
        endUserId: payload.endUserId ?? "",
        environment: payload.environment ?? "",
        release: payload.release ?? "",
        tags: payload.tags ?? [],
        traceName: payload.traceName ?? "",
        inputTokens: payload.inputTokens ?? Number(payload.metadata?.inputTokens ?? 0),
        outputTokens: payload.outputTokens ?? Number(payload.metadata?.outputTokens ?? 0),
        ttftMs: payload.ttftMs ?? Number(payload.metadata?.ttftMs ?? payload.metadata?.timeToFirstTokenMs ?? 0),
        retryCount: payload.retryCount ?? Number(payload.metadata?.retryCount ?? payload.metadata?.attempt ?? 0),
        errorType: cleanError(payload.errorType ?? String(payload.metadata?.errorType ?? "")),
        errorMessage: cleanError(payload.errorMessage ?? String(payload.metadata?.errorMessage ?? "")),
        isStreamChunk: payload.isStreamChunk ?? Boolean(payload.metadata?.isStreamChunk),
        streamSequence: payload.streamSequence ?? Number(payload.metadata?.streamSequence ?? 0),
        streamFinal: payload.streamFinal ?? Boolean(payload.metadata?.streamFinal ?? true),
        payloadFormat: payload.payloadFormat ?? "json",
        stackTrace: cleanError(payload.stackTrace ?? String(payload.metadata?.stackTrace ?? "")),
        timedOut: payload.timedOut ?? Boolean(payload.metadata?.timedOut),
        timeoutMs: payload.timeoutMs ?? Number(payload.metadata?.timeoutMs ?? 0),
        createdAt: payload.createdAt,
        nextTryExpected: nextTryExpected || undefined,
  };
  // SDKs up to 0.8 send the error text of a failed try only as its output, which is masked by now.
  if (nextTryExpected && payload.errorType && !spanEvent.errorMessage) spanEvent.errorMessage = spanEvent.output;
  // The SDKs resend spans they kept on disk after a crash, so a span id seen in the last day is answered
  // without storing (or counting) it again. Without Redis every span is stored, as before.
  // createdAt is part of the key, so integrations that reuse an id for different messages are not merged.
  const seenKey = `ingest-seen:${projectDocId}:${payload.spanId}:${spanEvent.streamSequence}:${payload.createdAt}`;
  let claimed = false;
  try {
    claimed = await claimOnce(seenKey, PENDING_SPAN_TTL_SECONDS, STORING);
    if (!claimed) {
      await refundPlanUsage(project, billedSpans, countedAt, reserved);
      // An earlier request is still saving this span and can still fail, so it is not answered as saved.
      if ((await getStrings([seenKey]))[0] !== "1") return tryAgainResponse("This span is still being saved. Retry this span.");
      return Response.json({ ok: true, spanId: payload.spanId, duplicate: true }, { status: 202, headers: rateLimitHeaders(ingestLimit, quota) });
    }
  } catch {
    // Redis is unavailable: store the span rather than risk dropping it.
  }
  // An agent can send its model calls as they happen and report a total that includes them when it ends. The calls keep
  // their price, so a run that never ends still has a cost, and the total only adds what they did not count.
  const runCost = runCostRole(payload);
  if (runCost) {
    const costKey = `ingest-run-cost:${projectDocId}:${payload.runId}:${runCost === "total" ? payload.spanId : payload.parentSpanId ?? ""}`;
    try {
      payload.costUsd = await shareRunCost(costKey, { id: payload.spanId, costUsd: payload.costUsd ?? 0, isTotal: runCost === "total", at: payload.createdAt, latencyMs: payload.latencyMs }, SEEN_SPAN_TTL_SECONDS);
      spanEvent.costUsd = payload.costUsd;
    } catch {
      // Redis is unavailable: keep both costs, so the run reads too high rather than losing its cost.
    }
  }
  try {
    await persistSpanInTurn(spanEvent);
  } catch (error) {
    // The span was not stored, so the SDK's retry must not be taken for a duplicate.
    if (claimed) await releaseClaim(seenKey);
    await reportHandledError("POST /api/ingest span storage", error);
    if (process.env.NODE_ENV !== "production") {
      // Local development without Tinybird: keep the run summary and span cache in Convex only.
      try {
        await convex.mutation(api.agentRuns.upsertRunFromSpan, {
          serverSecret: process.env.EVALUATION_INTERNAL_SECRET ?? "",
          runId: payload.runId,
          projectId: projectDocId,
          costUsd: payload.costUsd ?? 0,
          spanType: payload.spanType,
          createdAt: payload.createdAt,
          modelId: payload.modelId,
          sessionId: payload.sessionId,
          environment: payload.environment,
          release: payload.release,
          latencyMs: payload.latencyMs,
        });
        await convex.mutation(api.analyticsCache.upsertRunSpanCache, {
          projectId: projectDocId,
          runId: payload.runId,
          runStatus: payload.spanType === "error" ? "failed" : payload.spanType === "run_end" ? "completed" : "running",
          spans: [{
            spanId: payload.spanId,
            runId: payload.runId,
            projectId: String(projectDocId),
            spanType: payload.spanType,
            input: jsonString(payload.input),
            output: jsonString(payload.output),
            attachments: JSON.stringify(payload.attachments ?? []),
            latencyMs: payload.latencyMs,
            costUsd: payload.costUsd ?? 0,
            modelId: payload.modelId ?? "",
            toolName: payload.toolName ?? "",
            parentSpanId: payload.parentSpanId ?? "",
            metadata: payload.metadata ?? {},
            inputTokens: payload.inputTokens ?? 0,
            outputTokens: payload.outputTokens ?? 0,
            ttftMs: payload.ttftMs ?? 0,
            retryCount: payload.retryCount ?? 0,
            errorType: payload.errorType ?? "",
            errorMessage: payload.errorMessage ?? "",
            isStreamChunk: payload.isStreamChunk ?? false,
            streamSequence: payload.streamSequence ?? 0,
            streamFinal: payload.streamFinal ?? true,
            payloadFormat: payload.payloadFormat ?? "json",
            stackTrace: payload.stackTrace ?? "",
            timedOut: payload.timedOut ?? false,
            timeoutMs: payload.timeoutMs ?? 0,
            createdAt: payload.createdAt,
          }],
          refresh: "normal",
          apiKeyHash: hashApiKey(apiKey),
        });
        console.warn("Development ingest fallback persisted the run summary directly to Convex.");
      } catch (fallbackError) {
        console.error("Development ingest fallback could not persist the run summary:", fallbackError);
      }
      return Response.json({ ok: true, spanId: payload.spanId, storage: "development-fallback" }, { status: 202 });
    }
    await refundPlanUsage(project, billedSpans, countedAt, reserved);
    return Response.json(
      { error: "Span storage is temporarily unavailable. Retry this span.", code: "storage_unavailable" },
      { status: 503, headers: { "Retry-After": "5" } },
    );
  }
  if (claimed) await extendClaim(seenKey, SEEN_SPAN_TTL_SECONDS);
  if (payload.promptVersionId) {
    try {
      await convex.mutation(api.prompts.linkTraceFromApiKey, {
        projectId: projectDocId,
        apiKeyHash: hashApiKey(apiKey),
        promptVersionId: payload.promptVersionId as Id<"promptVersions">,
        traceId: payload.runId,
        spanId: payload.spanId,
      });
    } catch (error) {
      console.warn("Prompt trace link rejected:", error);
    }
  }
  // Evaluations and alert thresholds run in the background. The span is already stored, so the SDK
  // gets its answer now instead of waiting on the queue's round trip.
  // The job only has work when the project has online evaluators or the span is an error (failed-run alert).
  // Each job is billed as several queue executions, so projects known to have no evaluators skip it.
  const needsFollowUp = !isNote && (payload.spanType === "error" || (project.hasOnlineEvaluators !== false && !noEvaluatorsCache.get(String(projectDocId))));
  if (needsFollowUp) after(async () => {
    try {
      await queueFollowUp(spanEvent);
    } catch (err) {
      console.warn("Background follow-up for a stored span could not be queued:", err);
    }
  });

  return Response.json(
    { ok: true, spanId: payload.spanId },
    { status: 202, headers: rateLimitHeaders(ingestLimit, quota) },
  );
}

export const POST = withRequestId(handlePost);
