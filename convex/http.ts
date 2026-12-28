import { redactJudgeText as redactSensitive } from "../src/lib/judge-redaction";
import type { JudgeRun } from "../src/lib/judge-steps";
import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { api, internal } from "./_generated/api";
import { DEFAULT_JUDGE_MODEL, gradeFailureStatus, JudgeKeyMissingError, JudgeNoAnswerError, OwnConnectionUnusableError, judgeCost, judgeModel, judgeRubric, startOfUtcDay, stepMatches, templateMatches } from "./autoScoring";
import { verifyUnsubscribeToken } from "./emailUnsubscribe";
import { scopeAllows } from "./apiKeyAccess";
import { webhookBlockReason } from "./webhookGuard";
import { PROVIDER_PRESETS, chatUrl, checkBaseUrl, connectionModel, liveModel, ownChatBody, ownConnectionModel, ownKeyErrorMessage } from "../src/lib/llm-providers";
import { hostedKey } from "../src/lib/hosted-keys";
import { AiMeter, JUDGE_MAX_OUTPUT_TOKENS, retryBudgetWrite, totalMaxCostMicroUsd, type AiCall } from "../src/lib/ai-cost";
import { AI_DOWN_MESSAGE, hostedProblem, noReply, readGrade } from "../src/lib/ai-answer";
import { answerLimit } from "../src/lib/openai-chat";
import { FEEDBACK_WAITING, feedbackRefusal, withConflictRetry } from "../src/lib/feedback-answers";
import type { Id } from "./_generated/dataModel";
import { authComponent, createAuth } from "./betterAuth/auth";

const http = httpRouter();
authComponent.registerRoutes(http, createAuth);

http.route({
  path: "/health",
  method: "GET",
  handler: httpAction(async () => Response.json({
    ok: true,
    service: "uncoil-convex",
    region: (process.env.UNCOIL_REGION ?? process.env.TRACIFY_REGION) ?? "unknown",
    checkedAt: new Date().toISOString(),
  }, { headers: { "Cache-Control": "no-store" } })),
});

const HTML = { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" };
const page = (message: string, button = "") => new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Uncoil emails</title><body style="font-family:Arial,sans-serif;max-width:420px;margin:15vh auto;padding:0 16px"><p>${message}</p>${button}</body>`, { headers: HTML });

// GET only shows a confirm button, so mail scanners that open links cannot unsubscribe anyone by accident.
http.route({
  path: "/email/unsubscribe",
  method: "GET",
  handler: httpAction(async (_ctx, request) => {
    const token = new URL(request.url).searchParams.get("t") ?? "";
    const parsed = await verifyUnsubscribeToken(token);
    if (!parsed) return page("This unsubscribe link is not valid.");
    return page(parsed.scope === "setup" ? "Stop setup reminder emails from Uncoil?" : parsed.scope === "alerts" ? "Stop failed-run emails from Uncoil?" : "Stop the weekly Uncoil summary email?", `<form method="post" action="/email/unsubscribe?t=${encodeURIComponent(token)}"><button type="submit" style="padding:8px 16px">Unsubscribe</button></form>`);
  }),
});

// POST also serves the one-click unsubscribe sent by mail apps.
http.route({
  path: "/email/unsubscribe",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const parsed = await verifyUnsubscribeToken(new URL(request.url).searchParams.get("t") ?? "");
    if (!parsed) return page("This unsubscribe link is not valid.");
    if (parsed.scope === "setup") {
      await ctx.runMutation(internal.setupNudge.optOut, { ownerId: parsed.id });
      return page("Done. You will not get setup reminder emails from Uncoil anymore.");
    }
    if (parsed.scope === "alerts") {
      await ctx.runMutation(internal.failureEmail.optOut, { ownerId: parsed.id });
      return page("Done. You will not get failed-run emails from Uncoil anymore. Slack, Discord and alert rules keep working.");
    }
    await ctx.runMutation(internal.weeklySummary.optOut, { summaryId: parsed.id as Id<"weeklySummaries"> });
    return page("Done. You will not get the weekly summary email anymore. You can turn it back on from Alerts in your dashboard.");
  }),
});

type ExecutionBody = {
  /** Set by "run on past runs": grade with this evaluator only, ignoring its live settings. */
  backfillEvaluatorId?: string;
  /** Sent by web servers that read the project's own connection again when this answers 409. */
  readsConnectionAgain?: boolean;
  /** Sent by web servers that show the AI switch. Without it nobody could have turned the AI on, so the switch is not asked. */
  hasAiSwitch?: boolean;
  /** The web server found the project's own connection but could not open it, or could not tell. */
  judgeUnusable?: boolean;
  projectId: string;
  traceId: string;
  spanId?: string;
  spanType: string;
  input: string;
  output: string;
  expectedOutput?: string;
  modelId?: string;
  environment?: string;
  tags?: string[];
  metadata?: string;
  /** What the run did before its final answer. Sent with run ends only. */
  run?: JudgeRun;
  /** The project's own model connection, decrypted on the web server for this request only. Never stored. */
  judge?: { apiKey: string; baseUrl: string; model: string | null; provider: string };
};

type FeedbackBody = {
  apiKey: string;
  projectId: string;
  traceId: string;
  spanId?: string;
  kind: "thumb" | "star" | "text";
  value: number | boolean | string;
  scoreName?: string;
  reason?: string;
  comment?: string;
  endUserId?: string;
  dedupeKey?: string;
};


type JudgeReply = { choices?: Array<{ message?: { content?: string } }>; usage?: { prompt_tokens?: number; completion_tokens?: number }; error?: { message?: string } };
const JUDGE_RETRIES = 1;

/** Calls the judge, with one retry. Every request is counted by `meter`, also one that failed or timed out. */
async function fetchJudge(url: string, init: RequestInit, model: string, meter: AiMeter, retries = JUDGE_RETRIES) {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const response = await meter.track(model, async () => {
        const reply = await fetch(url, { ...init, signal: AbortSignal.timeout(10_000) });
        const data = await reply.json() as JudgeReply;
        return { ok: reply.ok, status: reply.status, data, usage: { inputTokens: data.usage?.prompt_tokens, outputTokens: data.usage?.completion_tokens } };
      });
      if (response.ok || attempt === retries) return response;
      lastError = new Error(`Judge request returned ${response.status}`);
    } catch (error) {
      lastError = error;
      if (attempt === retries) throw error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Judge request failed");
}

export async function hmacApiKey(apiKey: string) {
  const secret = (process.env.UNCOIL_API_KEY_HASH_SECRET ?? process.env.TRACIFY_API_KEY_HASH_SECRET);
  if (!secret) throw new Error("API key hashing is not configured");
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(apiKey));
  return Array.from(new Uint8Array(signature)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function codeEvaluate(rule: string, output: string, expectedOutput?: string): { value: number | boolean | string; status: "passed" | "failed"; explanation: string } {
  const normalized = rule.trim();
  const lower = normalized.toLowerCase();
  if (lower === "not_empty") return { value: output.trim().length > 0, status: output.trim().length > 0 ? "passed" : "failed", explanation: output.trim().length > 0 ? "Output is non-empty." : "Output is empty." };
  if (lower === "exact_match" || lower === "equals_expected") {
    const passed = expectedOutput !== undefined && output.trim() === expectedOutput.trim();
    return { value: passed, status: passed ? "passed" : "failed", explanation: passed ? "Output matches the expected value." : "Output does not match the expected value." };
  }
  if (lower.startsWith("contains:")) {
    const needle = normalized.slice(9).trim();
    const passed = output.toLowerCase().includes(needle.toLowerCase());
    return { value: passed, status: passed ? "passed" : "failed", explanation: passed ? `Output contains '${needle}'.` : `Output does not contain '${needle}'.` };
  }
  if (lower.startsWith("regex:")) {
    const source = normalized.slice(6).trim();
    const match = source.match(/^\/(.*)\/([gimsuy]*)$/);
    const expression = match ? new RegExp(match[1], match[2]) : new RegExp(source);
    const passed = expression.test(output);
    return { value: passed, status: passed ? "passed" : "failed", explanation: passed ? "Regular expression matched." : "Regular expression did not match." };
  }
  if (lower === "json_valid") {
    try { JSON.parse(output); return { value: true, status: "passed", explanation: "Output is valid JSON." }; } catch { return { value: false, status: "failed", explanation: "Output is not valid JSON." }; }
  }
  if (lower.startsWith("numeric_range:")) {
    const [minimum, maximum] = normalized.slice(14).split(",").map(Number);
    const value = Number(output.trim());
    const passed = Number.isFinite(value) && Number.isFinite(minimum) && Number.isFinite(maximum) && value >= minimum && value <= maximum;
    return { value: passed, status: passed ? "passed" : "failed", explanation: passed ? `Numeric value is within ${minimum}–${maximum}.` : `Numeric value is outside ${minimum}–${maximum}.` };
  }
  if (lower.startsWith("json_schema:")) {
    try {
      const value = JSON.parse(output) as Record<string, unknown>;
      const schema = JSON.parse(normalized.slice(12)) as { required?: string[]; properties?: Record<string, { type?: string }> };
      const missing = (schema.required ?? []).filter((key) => !(key in value));
      const invalid = Object.entries(schema.properties ?? {}).find(([key, definition]) => key in value && definition.type && typeof value[key] !== definition.type);
      const passed = missing.length === 0 && !invalid;
      return { value: passed, status: passed ? "passed" : "failed", explanation: passed ? "Output matches the JSON Schema checks." : missing.length ? `Missing required field: ${missing[0]}.` : `Field ${invalid?.[0]} has the wrong type.` };
    } catch { return { value: false, status: "failed", explanation: "Output or JSON Schema is invalid." }; }
  }
  if (lower.startsWith("custom:")) {
    const functionName = lower.slice(7).trim();
    const customFunctions: Record<string, (value: string) => { passed: boolean; explanation: string }> = {
      has_citation: (value) => ({ passed: /\[[^\]]+\]|https?:\/\//i.test(value), explanation: "Output contains a citation or URL." }),
      no_pii: (value) => ({ passed: !/\b\S+@\S+\.\S+\b|\b\d{3}[-.]\d{2}[-.]\d{4}\b/.test(value), explanation: "Output does not match the configured PII patterns." }),
      non_empty_json: (value) => { try { const parsed = JSON.parse(value); return { passed: parsed !== null && typeof parsed === "object" && Object.keys(parsed).length > 0, explanation: "Output is a non-empty JSON object." }; } catch { return { passed: false, explanation: "Output is not a valid JSON object." }; } },
    };
    const evaluator = customFunctions[functionName];
    if (!evaluator) throw new Error("Unknown custom function. Approved functions: has_citation, no_pii, non_empty_json.");
    const result = evaluator(output);
    return { value: result.passed, status: result.passed ? "passed" : "failed", explanation: result.explanation };
  }
  throw new Error("Unsupported rule. Use not_empty, exact_match, contains:<text>, regex:/pattern/, or json_valid.");
}


http.route({
  path: "/evaluation/online",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const secret = process.env.EVALUATION_INTERNAL_SECRET;
    if (!secret || request.headers.get("x-uncoil-evaluation-secret") !== secret) return new Response("Unauthorized", { status: 401 });
    let body: ExecutionBody;
    try { body = await request.json() as ExecutionBody; } catch { return Response.json({ error: "Invalid JSON" }, { status: 422 }); }
    if (!body.projectId || !body.traceId || !body.spanId) return Response.json({ error: "projectId, traceId, and spanId are required" }, { status: 422 });
    const projectId = body.projectId as never;
    // A backfill grades one past run with one chosen evaluator, whether or not that evaluator is switched on for live runs.
    const backfillId = body.backfillEvaluatorId;
    const bundle = (await ctx.runQuery(internal.evaluationEngine.getExecutionBundle, { projectId })).filter((item) => !backfillId || item.evaluator._id === backfillId);
    // Most projects have no online evaluators; skip the job write (and the rest) for them.
    if (!bundle.some((item) => backfillId || item.version.config.enabledOnline)) return Response.json({ ok: true, noEvaluators: true, evaluated: 0, results: [] });
    const ownAddress = body.judge?.apiKey ? checkBaseUrl(body.judge.baseUrl, true) : null;
    const ownJudge = body.judge && ownAddress?.ok ? { apiKey: body.judge.apiKey, url: chatUrl(ownAddress.url), model: connectionModel(body.judge.provider, body.judge.model), provider: body.judge.provider } : null;
    // A project that chose its own connection is never graded on Uncoil's key, whatever the web server sent.
    const ownUnusable = !ownJudge && bundle.some((item) => item.evaluator.type === "llm_judge" && (backfillId || item.version.config.enabledOnline)) && await ctx.runQuery(internal.llmConnections.hasConnection, { projectId });
    // The caller had no connection on file and there is one now: it reads it again and sends the step once more.
    if (body.readsConnectionAgain && ownUnusable && !body.judge && !body.judgeUnusable) return Response.json({ error: "This project has its own model connection", code: "own_connection" }, { status: 409 });
    const jobId = await ctx.runMutation(internal.evaluationEngine.createOnlineJob, { projectId, traceId: body.traceId });
    const outputs: Array<{ resultId?: string; evaluatorId: string; scoreName?: string; value?: number | boolean | string; status: string; noAnswer?: boolean; /** Why the answer looks wrong. */ looksWrong?: string }> = [];
    for (const item of bundle) {
      const config = item.version.config;
      const dedupeKey = `${body.traceId}:${body.spanId}:${item.evaluator._id}:${item.version.version}`;
      const looksWrong = config.template === "looks_wrong";
      if (looksWrong && body.spanType === "run_end" && (backfillId || config.enabledOnline)) {
        // The caller may never have heard the first answer, so a wrong run is named again, also when the share or the daily cap would leave the run out now.
        const earlier = await ctx.runQuery(internal.evaluators.gradeOf, { dedupeKey });
        if (earlier?.status === "failed") outputs.push({ evaluatorId: item.evaluator._id, status: "failed", looksWrong: earlier.explanation ?? "" });
        if (earlier) continue;
      }
      if (!backfillId) {
        if (!config.enabledOnline) continue;
        if (!stepMatches(config.trigger, { spanType: body.spanType, modelId: body.modelId })) continue;
        if (Math.random() > config.sampleRate) continue;
      }
      if (!templateMatches(config.template, { spanType: body.spanType })) continue;
      // Without the run's steps this check would call every action made up, so an older web server that does not send them gets no grade.
      if (looksWrong && !body.run) continue;
      if (!backfillId && config.trigger?.dailyLimit !== undefined) {
        const gradedToday = await ctx.runQuery(internal.evaluators.gradesToday, { evaluatorId: item.evaluator._id, since: startOfUtcDay(Date.now()), limit: config.trigger.dailyLimit });
        if (gradedToday >= config.trigger.dailyLimit) continue;
      }
      const judgeKey = ownJudge?.apiKey ?? hostedKey("OPENAI_API_KEY");
      const configured = liveModel(judgeModel(config.model)?.id ?? DEFAULT_JUDGE_MODEL);
      const model = ownJudge ? ownConnectionModel(ownJudge.provider, ownJudge.model, configured) : configured;
      let holdId: Id<"aiBudgetHolds"> | null = null;
      let answered = false;
      let messages: Array<{ role: "system" | "user"; content: string }> = [];
      let meter = new AiMeter([]);
      if (item.evaluator.type !== "code") {
        // A step that was sent again (or a retried job) keeps its first grade, so it is never judged or counted twice.
        if (await ctx.runQuery(internal.evaluators.gradeOf, { dedupeKey })) continue;
        const prompt = judgeRubric(config, item.evaluator.criteria);
        messages = [{ role: "system", content: `${redactSensitive(prompt)}\nReturn only JSON with score, passed, and explanation. score must be between 0 and 1.` }, { role: "user", content: JSON.stringify({ input: redactSensitive(body.input ?? ""), ...(looksWrong ? body.run : {}), output: redactSensitive(body.output ?? ""), expectedOutput: body.expectedOutput ? redactSensitive(body.expectedOutput) : undefined, metadata: body.metadata ? redactSensitive(body.metadata) : {} }) }];
        // Every project gets a number of AI checks on our model key, inside the monthly AI budget; code checks and the project's own key are not counted.
        if (!ownJudge && !ownUnusable && judgeKey) {
          const calls = Array<AiCall>(1 + JUDGE_RETRIES).fill({ model, input: messages.map((message) => message.content), maxOutputTokens: JUDGE_MAX_OUTPUT_TOKENS });
          const grant = await retryBudgetWrite(() => ctx.runMutation(internal.evaluators.takeAiCheck, { projectId, maxMicroUsd: totalMaxCostMicroUsd(calls), hasSwitch: body.hasAiSwitch === true }));
          if (!grant.ok) continue;
          holdId = grant.holdId;
          meter = new AiMeter(calls);
        }
      }
      const startedAt = Date.now();
      // What is stored when a call on the project's own connection fails. A raw error can repeat the key that was sent.
      let ownFailure = "Your own AI connection didn't give an answer that could be read.";
      try {
        let value: number | boolean | string;
        let status: "passed" | "failed";
        let explanation: string;
        let dataType = config.scoreType;
        let costUsd = 0;
        if (item.evaluator.type === "code") {
          const result = codeEvaluate(config.rule || item.evaluator.criteria, body.output, body.expectedOutput);
          value = result.value; status = result.status; explanation = result.explanation;
        } else {
          if (ownUnusable) throw new OwnConnectionUnusableError();
          if (!judgeKey) throw new JudgeKeyMissingError();
          // A typed address is looked up right before each use, since its name can point somewhere else by now.
          if (ownAddress?.ok && ownJudge && !PROVIDER_PRESETS.some((preset) => preset.baseUrl === ownAddress.url) && await webhookBlockReason(ownAddress.url)) throw new OwnConnectionUnusableError();
          const reply = await fetchJudge(ownJudge?.url ?? "https://api.openai.com/v1/chat/completions", { method: "POST", redirect: "error", headers: { "content-type": "application/json", authorization: `Bearer ${judgeKey}` }, body: JSON.stringify({ ...ownChatBody(model, messages, { temperature: 0, json: true }), ...(ownJudge ? {} : answerLimit(model, JUDGE_MAX_OUTPUT_TOKENS)) }) }, model, meter).catch(noReply(ownJudge));
          const chat = reply && { response: reply, data: reply.data };
          const problem = ownJudge ? null : hostedProblem(chat);
          if (problem || !reply || !chat) throw new JudgeNoAnswerError(problem ?? AI_DOWN_MESSAGE);
          const data = reply.data;
          if (!reply.ok) { ownFailure = ownKeyErrorMessage(reply.status); throw new Error(ownFailure); }
          const parsed = readGrade(chat, true);
          const score = parsed?.score;
          answered = parsed !== null;
          if (!parsed || score === undefined || score < 0 || score > 1) throw new Error("Judge returned an invalid score");
          value = config.scoreType === "boolean" ? Boolean(parsed.passed) : config.scoreType === "categorical" ? String(parsed.label || parsed.score) : config.scoreType === "text" ? String(parsed.explanation || "") : score;
          dataType = config.scoreType;
          status = Boolean(parsed.passed ?? score >= (config.minScore ?? 0.5)) ? "passed" : "failed";
          explanation = String(parsed.explanation || "");
          // Grades on the project's own key cost Uncoil nothing; their provider bills them.
          costUsd = ownJudge ? 0 : judgeCost(model, data.usage?.prompt_tokens || 0, data.usage?.completion_tokens || 0);
        }
        // Many grades saved at the same moment can collide. A second try keeps the grade, and the dedupe key keeps it from being saved twice.
        const { resultId } = await retryBudgetWrite(() => ctx.runMutation(internal.evaluationEngine.persistExecutionResult, { projectId, jobId, evaluatorId: item.evaluator._id, evaluatorVersion: item.version.version, traceId: body.traceId, spanId: body.spanId, environment: body.environment, modelId: body.modelId, tags: body.tags, value, dataType, status, explanation, latencyMs: Date.now() - startedAt, costUsd, dedupeKey }));
        outputs.push({ resultId, evaluatorId: item.evaluator._id, scoreName: item.evaluator.name, value, status, ...(looksWrong && status === "failed" ? { looksWrong: explanation } : {}) });
      } catch (error) {
        const failureStatus = gradeFailureStatus(error);
        await retryBudgetWrite(() => ctx.runMutation(internal.evaluationEngine.persistExecutionResult, { projectId, jobId, evaluatorId: item.evaluator._id, evaluatorVersion: item.version.version, traceId: body.traceId, spanId: body.spanId, environment: body.environment, modelId: body.modelId, tags: body.tags, value: false, dataType: "boolean", status: failureStatus, explanation: error instanceof JudgeNoAnswerError || error instanceof OwnConnectionUnusableError ? error.message : failureStatus === "skipped" ? "Skipped: no model key is set." : "Evaluator execution failed.", latencyMs: Date.now() - startedAt, error: ownJudge && item.evaluator.type !== "code" ? ownFailure : error instanceof Error ? error.message : "Evaluator execution failed", dedupeKey: failureStatus === "skipped" ? undefined : dedupeKey }));
        outputs.push({ evaluatorId: item.evaluator._id, status: failureStatus, noAnswer: error instanceof JudgeNoAnswerError || undefined });
      } finally {
        // If this fails, the reservation and the check stay counted, so the budget never undercounts.
        if (holdId) await retryBudgetWrite(() => ctx.runMutation(internal.freeAiBudget.settleInternal, { holdId, microUsd: meter.microUsd, noAnswer: answered ? undefined : meter.promptMayBeCause ? "unanswered" as const : "refused" as const })).catch((error) => console.error("AI budget could not be settled:", error));
      }
    }
    return Response.json({ ok: true, evaluated: outputs.filter((output) => output.status !== "skipped").length, results: outputs, readsRun: bundle.some((item) => item.version.config.enabledOnline && item.version.config.template === "looks_wrong") });
  }),
});

http.route({
  path: "/evaluation/feedback",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    let body: FeedbackBody;
    try { body = await request.json() as FeedbackBody; } catch { return Response.json({ error: "Invalid JSON" }, { status: 422 }); }
    if (!body.apiKey || !body.projectId || !body.traceId || body.value === undefined) return Response.json({ error: "apiKey, projectId, traceId, and value are required" }, { status: 422 });
    const project = await ctx.runQuery(api.projects.getProjectByApiKey, { apiKeyHash: await hmacApiKey(body.apiKey) });
    if (!project || project._id !== body.projectId) return Response.json({ error: "Invalid API key" }, { status: 401 });
    if (!scopeAllows(project.apiKeyScope, "send")) return Response.json({ error: "This API key is read-only and cannot send data. Use a full-access key.", code: "key_scope" }, { status: 403 });
    let feedbackId: Id<"evaluationFeedback"> | null;
    try {
      feedbackId = await withConflictRetry(() => ctx.runMutation(api.evaluationEngine.recordApiFeedback, { projectId: project._id, internalSecret: process.env.EVALUATION_INTERNAL_SECRET || "", traceId: body.traceId, spanId: body.spanId, kind: body.kind, value: body.value, scoreName: body.scoreName, reason: body.reason, comment: body.comment, endUserId: body.endUserId, dedupeKey: body.dedupeKey }));
    } catch (error) {
      const refusal = feedbackRefusal(error);
      if (!refusal) throw error;
      return Response.json({ error: refusal.message }, { status: refusal.status });
    }
    if (!feedbackId) return Response.json(FEEDBACK_WAITING, { status: 202 });
    return Response.json({ ok: true, feedbackId });
  }),
});

export default http;
