import { NextRequest } from "next/server";
import { api } from "@/../convex/_generated/api";
import { getAuthedConvexClient } from "@/lib/convex-server";
import { denyWithoutEditAccess } from "@/lib/edit-access";
import { openAiUsage, traceOperation, tracedJsonRequest } from "@/lib/llm-trace";
import { AI_CHECK_LIMIT_MESSAGE } from "@/lib/plan-limits";
import { openOwnConnection } from "@/lib/own-connection";
import { chatUrl } from "@/lib/project-llm";
import { DEFAULT_SMALL_MODEL, jsonAnswer, liveModel, ownChatBody, ownConnectionModel, ownKeyErrorMessage } from "@/lib/llm-providers";

function codeEvaluate(rule: string, output: string, expectedOutput?: string) {
  const normalized = rule.trim();
  const lower = normalized.toLowerCase();
  if (lower === "not_empty") return { value: output.trim().length > 0, status: output.trim().length > 0 ? "passed" as const : "failed" as const, explanation: output.trim().length > 0 ? "Output is non-empty." : "Output is empty." };
  if (lower === "exact_match" || lower === "equals_expected") { const passed = expectedOutput !== undefined && output.trim() === expectedOutput.trim(); return { value: passed, status: passed ? "passed" as const : "failed" as const, explanation: passed ? "Output matches expected output." : "Output does not match expected output." }; }
  if (lower.startsWith("contains:")) { const needle = normalized.slice(9).trim(); const passed = output.toLowerCase().includes(needle.toLowerCase()); return { value: passed, status: passed ? "passed" as const : "failed" as const, explanation: passed ? `Output contains '${needle}'.` : `Output does not contain '${needle}'.` }; }
  if (lower === "json_valid") { try { JSON.parse(output); return { value: true, status: "passed" as const, explanation: "Output is valid JSON." }; } catch { return { value: false, status: "failed" as const, explanation: "Output is not valid JSON." }; } }
  throw new Error("Unsupported offline rule");
}

/** A failed call on the project's own connection, in our words. */
class OwnConnectionError extends Error {
  constructor(status: number) { super(ownKeyErrorMessage(status)); }
}

export async function POST(request: NextRequest) {
  let body: { projectId?: string; jobId?: string };
  try { body = await request.json() as { projectId?: string; jobId?: string }; } catch { return Response.json({ error: "Invalid JSON" }, { status: 422 }); }
  const invalid = (["projectId", "jobId"] as const).find((field) => typeof body?.[field] !== "string" || !body[field]);
  if (invalid) return Response.json({ error: `${invalid} must be a non-empty string` }, { status: 422 });
  let convex;
  try { convex = await getAuthedConvexClient(); } catch { return Response.json({ error: "Authentication or Convex configuration is unavailable" }, { status: 503 }); }
  let setup;
  try {
    setup = await convex.query(api.evaluationEngine.getOfflineBundle, { projectId: body.projectId as never, jobId: body.jobId as never });
  } catch {
    // Invalid Convex IDs and inaccessible projects should not surface as 500s.
    return Response.json({ error: "Offline evaluation job not found" }, { status: 404 });
  }
  if (!setup) return Response.json({ error: "Offline evaluation job not found" }, { status: 404 });
  if (setup.job.status !== "queued") return Response.json({ error: "This test set run has already started" }, { status: 409 });
  const finish = (status: "completed" | "partial" | "failed", error?: string) => convex.mutation(api.evaluationEngine.setJobStatus, { projectId: body.projectId as never, jobId: body.jobId as never, status, error });
  if (!setup.job.prompt) {
    // Nothing starts a queued job again, so it would look queued for good.
    await finish("failed", "This job has no candidate prompt").catch(() => {});
    return Response.json({ error: "This job has no candidate prompt" }, { status: 422 });
  }
  // The project's own model connection runs the answers and AI grades on its own key, outside the Free daily AI check limit.
  const { own, stop } = await openOwnConnection(convex, body.projectId as string);
  if (stop) {
    const { error } = await stop.clone().json() as { error: string };
    await finish("failed", error).catch(() => {});
    return stop;
  }
  // Refused for people who may not change the project, before any model call is made.
  try {
    await convex.mutation(api.evaluationEngine.setJobStatus, { projectId: body.projectId as never, jobId: body.jobId as never, status: "running" });
  } catch (error) {
    console.error("Offline evaluation start failed:", error);
    const denied = await denyWithoutEditAccess(convex, body.projectId as string, "This test set run could not be started. Running one needs a developer or admin role.").catch(() => null);
    return denied ?? Response.json({ error: "This test set run could not be started. Try again in a minute." }, { status: 503 });
  }
  let failed = 0;
  // With an own connection only sentences of ours are stored or shown: a raw error can repeat the key that was sent.
  const describe = (error: unknown, fallback: string) => error instanceof OwnConnectionError ? error.message : own ? "Your own AI connection didn't give an answer that could be read." : error instanceof Error ? error.message : fallback;
  try {
    await traceOperation("Offline evaluation", async () => { for (const item of setup.items) {
      // Each candidate answer and each AI judge grade is one call on Uncoil's model key, counted against a Free project's daily AI checks.
      if (!own && (await convex.mutation(api.evaluators.useAiCheck, { projectId: body.projectId as never })) !== true) throw new Error(AI_CHECK_LIMIT_MESSAGE);
      const model = own ? ownConnectionModel(own.provider, own.model, setup.job.model || DEFAULT_SMALL_MODEL) : liveModel(setup.job.model || DEFAULT_SMALL_MODEL);
      const { response, data } = await tracedJsonRequest<{ choices?: Array<{ message?: { content?: string } }>; error?: { message?: string } }>({ provider: own?.provider ?? "openai", model, operation: "Offline evaluation", keySource: own ? "project" : "server", usage: openAiUsage }, () => fetch(own ? chatUrl(own.baseUrl) : "https://api.openai.com/v1/chat/completions", { method: "POST", redirect: "error", headers: { "content-type": "application/json", authorization: `Bearer ${own?.apiKey ?? process.env.OPENAI_API_KEY ?? ""}` }, body: JSON.stringify(ownChatBody(model, [{ role: "system", content: setup.job.prompt ?? "" }, { role: "user", content: item.input }], { temperature: 0 })) }));
      if (!response.ok) throw own ? new OwnConnectionError(response.status) : new Error(data.error?.message || "Model request failed");
      const output = data.choices?.[0]?.message?.content || "";
      for (const evaluator of setup.evaluators) {
        const startedAt = Date.now();
        try {
          let value: number | boolean | string;
          let status: "passed" | "failed";
          let explanation: string;
          if (evaluator.evaluator.type === "code") { const result = codeEvaluate(evaluator.version.config.rule || evaluator.evaluator.criteria, output, item.expectedOutput); value = result.value; status = result.status; explanation = result.explanation; }
          else {
            if (!own && (await convex.mutation(api.evaluators.useAiCheck, { projectId: body.projectId as never })) !== true) throw new Error(AI_CHECK_LIMIT_MESSAGE);
            const judgeModel = own ? ownConnectionModel(own.provider, own.model, evaluator.version.config.model || DEFAULT_SMALL_MODEL) : liveModel(evaluator.version.config.model || DEFAULT_SMALL_MODEL);
            const { response: judge, data: judged } = await tracedJsonRequest<{ choices?: Array<{ message?: { content?: string } }>; error?: { message?: string } }>({ provider: own?.provider ?? "openai", model: judgeModel, operation: "Offline evaluation", keySource: own ? "project" : "server", usage: openAiUsage }, () => fetch(own ? chatUrl(own.baseUrl) : "https://api.openai.com/v1/chat/completions", { method: "POST", redirect: "error", headers: { "content-type": "application/json", authorization: `Bearer ${own?.apiKey ?? process.env.OPENAI_API_KEY ?? ""}` }, body: JSON.stringify(ownChatBody(judgeModel, [{ role: "system", content: `${evaluator.version.config.prompt || evaluator.evaluator.criteria}\nReturn only JSON with score, passed, ${evaluator.version.config.scoreType === "categorical" ? "label, " : ""}and explanation. score must be between 0 and 1.` }, { role: "user", content: JSON.stringify({ input: item.input, output, expectedOutput: item.expectedOutput }) }], { temperature: 0, json: true })) }));
            if (!judge.ok) throw own ? new OwnConnectionError(judge.status) : new Error(judged.error?.message || "Judge request failed");
            const parsed = jsonAnswer(judged.choices?.[0]?.message?.content);
            const score = Number(parsed.score);
            if (!Number.isFinite(score)) throw new Error("Judge returned an invalid score");
            value = evaluator.version.config.scoreType === "boolean" ? Boolean(parsed.passed) : evaluator.version.config.scoreType === "categorical" ? String(parsed.label || "unknown") : evaluator.version.config.scoreType === "text" ? String(parsed.explanation || "") : Math.max(0, Math.min(1, score));
            status = Boolean(parsed.passed ?? score >= (evaluator.version.config.minScore ?? 0.5)) ? "passed" : "failed";
            explanation = String(parsed.explanation || "");
          }
          await convex.mutation(api.evaluationEngine.recordOfflineResult, { projectId: body.projectId as never, jobId: body.jobId as never, evaluatorId: evaluator.evaluator._id, evaluatorVersion: evaluator.version.version, datasetItemId: item._id, value, dataType: evaluator.version.config.scoreType, status, explanation, latencyMs: Date.now() - startedAt });
          if (status === "failed") failed += 1;
        } catch (error) { if (error instanceof Error && error.message === AI_CHECK_LIMIT_MESSAGE) throw error; failed += 1; await convex.mutation(api.evaluationEngine.recordOfflineResult, { projectId: body.projectId as never, jobId: body.jobId as never, evaluatorId: evaluator.evaluator._id, evaluatorVersion: evaluator.version.version, datasetItemId: item._id, value: false, dataType: "boolean", status: "error", error: evaluator.evaluator.type === "code" && error instanceof Error ? error.message : describe(error, "Evaluator failed") }); }
      }
    } }, { items: setup.items.length });
    await finish(failed ? "partial" : "completed");
    return Response.json({ ok: true, failed });
  } catch (error) {
    const message = describe(error, "Evaluation run failed");
    await finish("failed", message).catch(() => {});
    return Response.json({ error: message }, { status: 502 });
  }
}
