import { NextRequest } from "next/server";
import { api } from "@/../convex/_generated/api";
import { getAuthedConvexClient } from "@/lib/convex-server";
import { openAiUsage, traceOperation, tracedJsonRequest } from "@/lib/llm-trace";
import { ANSWER_MAX_OUTPUT_TOKENS, JUDGE_MAX_OUTPUT_TOKENS } from "@/lib/ai-cost";
import { AI_DOWN_MESSAGE, hasText, hasVerdict, hostedProblem, noReply } from "@/lib/ai-answer";
import { startAi } from "@/lib/free-ai";
import { temperatureField } from "@/lib/openai-chat";
import { chatUrl, getProjectLlm } from "@/lib/project-llm";
import { ownConnectionModel, ownKeyErrorMessage } from "@/lib/llm-providers";

/** No AI calls are left, so the whole run stops instead of marking every item as failed. */
class OutOfAiError extends Error {
  readonly status: number;
  constructor(refusal: { error: string; status: number }) { super(refusal.error); this.status = refusal.status; }
}

function codeEvaluate(rule: string, output: string, expectedOutput?: string) {
  const normalized = rule.trim();
  const lower = normalized.toLowerCase();
  if (lower === "not_empty") return { value: output.trim().length > 0, status: output.trim().length > 0 ? "passed" as const : "failed" as const, explanation: output.trim().length > 0 ? "Output is non-empty." : "Output is empty." };
  if (lower === "exact_match" || lower === "equals_expected") { const passed = expectedOutput !== undefined && output.trim() === expectedOutput.trim(); return { value: passed, status: passed ? "passed" as const : "failed" as const, explanation: passed ? "Output matches expected output." : "Output does not match expected output." }; }
  if (lower.startsWith("contains:")) { const needle = normalized.slice(9).trim(); const passed = output.toLowerCase().includes(needle.toLowerCase()); return { value: passed, status: passed ? "passed" as const : "failed" as const, explanation: passed ? `Output contains '${needle}'.` : `Output does not contain '${needle}'.` }; }
  if (lower === "json_valid") { try { JSON.parse(output); return { value: true, status: "passed" as const, explanation: "Output is valid JSON." }; } catch { return { value: false, status: "failed" as const, explanation: "Output is not valid JSON." }; } }
  throw new Error("Unsupported offline rule");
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
  if (!setup.job.prompt) return Response.json({ error: "This job has no candidate prompt" }, { status: 422 });
  const prompt = setup.job.prompt;
  await convex.mutation(api.evaluationEngine.setJobStatus, { projectId: body.projectId as never, jobId: body.jobId as never, status: "running" });
  // The project's own model connection runs the answers and AI grades on its own key, outside the Free daily AI check limit.
  const own = await getProjectLlm(convex, body.projectId as string);
  let failed = 0;
  try {
    await traceOperation("Offline evaluation", async () => { for (const item of setup.items) {
      // Each candidate answer and each AI judge grade is one call on Uncoil's model key, counted against a Free project's daily AI checks and daily cost limit for test sets.
      const model = own ? ownConnectionModel(own.provider, own.model, setup.job.model || "gpt-4o-mini") : setup.job.model || "gpt-4o-mini";
      const messages = [{ role: "system", content: prompt }, { role: "user", content: item.input }];
      const ai = await startAi({ convex, projectId: body.projectId, own, check: true, daily: "tests", calls: [{ model, input: messages.map((message) => message.content), maxOutputTokens: ANSWER_MAX_OUTPUT_TOKENS }] });
      if (!ai.ok) throw new OutOfAiError(ai);
      const reply = await ai.run(() => tracedJsonRequest<{ choices?: Array<{ message?: { content?: string } }>; error?: { message?: string } }>({ provider: own?.provider ?? "openai", model, operation: "Offline evaluation", keySource: own ? "project" : "server", usage: openAiUsage }, () => fetch(own ? chatUrl(own.baseUrl) : "https://api.openai.com/v1/chat/completions", { method: "POST", redirect: "error", headers: { "content-type": "application/json", authorization: `Bearer ${own?.apiKey ?? process.env.OPENAI_API_KEY ?? ""}` }, body: JSON.stringify({ model, ...temperatureField(model, 0), ...ai.limit(model, ANSWER_MAX_OUTPUT_TOKENS), messages }) })), hasText).catch(noReply(own));
      const problem = own ? null : hostedProblem(reply);
      if (problem || !reply) throw new Error(problem ?? AI_DOWN_MESSAGE);
      const { response, data } = reply;
      if (!response.ok) throw new Error(ownKeyErrorMessage(response.status));
      const output = data.choices?.[0]?.message?.content || "";
      for (const evaluator of setup.evaluators) {
        const startedAt = Date.now();
        try {
          let value: number | boolean | string;
          let status: "passed" | "failed";
          let explanation: string;
          if (evaluator.evaluator.type === "code") { const result = codeEvaluate(evaluator.version.config.rule || evaluator.evaluator.criteria, output, item.expectedOutput); value = result.value; status = result.status; explanation = result.explanation; }
          else {
            const judgeModel = own ? ownConnectionModel(own.provider, own.model, evaluator.version.config.model || "gpt-4o-mini") : evaluator.version.config.model || "gpt-4o-mini";
            const judgeMessages = [{ role: "system", content: evaluator.version.config.prompt || evaluator.evaluator.criteria }, { role: "user", content: JSON.stringify({ input: item.input, output, expectedOutput: item.expectedOutput }) }];
            const judgeAi = await startAi({ convex, projectId: body.projectId, own, check: true, daily: "tests", calls: [{ model: judgeModel, input: judgeMessages.map((message) => message.content), maxOutputTokens: JUDGE_MAX_OUTPUT_TOKENS }] });
            if (!judgeAi.ok) throw new OutOfAiError(judgeAi);
            const judgeReply = await judgeAi.run(() => tracedJsonRequest<{ choices?: Array<{ message?: { content?: string } }>; error?: { message?: string } }>({ provider: own?.provider ?? "openai", model: judgeModel, operation: "Offline evaluation", keySource: own ? "project" : "server", usage: openAiUsage }, () => fetch(own ? chatUrl(own.baseUrl) : "https://api.openai.com/v1/chat/completions", { method: "POST", redirect: "error", headers: { "content-type": "application/json", authorization: `Bearer ${own?.apiKey ?? process.env.OPENAI_API_KEY ?? ""}` }, body: JSON.stringify({ model: judgeModel, ...temperatureField(judgeModel, 0), response_format: { type: "json_object" }, ...judgeAi.limit(judgeModel, JUDGE_MAX_OUTPUT_TOKENS), messages: judgeMessages }) })), (result) => hasVerdict(result, true)).catch(noReply(own));
            const judgeProblem = own ? null : hostedProblem(judgeReply);
            if (judgeProblem || !judgeReply) throw new Error(judgeProblem ?? AI_DOWN_MESSAGE);
            const { response: judge, data: judged } = judgeReply;
            if (!judge.ok) throw new Error(ownKeyErrorMessage(judge.status));
            const parsed = JSON.parse(judged.choices?.[0]?.message?.content || "{}");
            const score = Number(parsed.score);
            if (!Number.isFinite(score)) throw new Error("Judge returned an invalid score");
            value = evaluator.version.config.scoreType === "boolean" ? Boolean(parsed.passed) : evaluator.version.config.scoreType === "categorical" ? String(parsed.label || "unknown") : evaluator.version.config.scoreType === "text" ? String(parsed.explanation || "") : Math.max(0, Math.min(1, score));
            status = Boolean(parsed.passed ?? score >= (evaluator.version.config.minScore ?? 0.5)) ? "passed" : "failed";
            explanation = String(parsed.explanation || "");
          }
          await convex.mutation(api.evaluationEngine.recordOfflineResult, { projectId: body.projectId as never, jobId: body.jobId as never, evaluatorId: evaluator.evaluator._id, evaluatorVersion: evaluator.version.version, datasetItemId: item._id, value, dataType: evaluator.version.config.scoreType, status, explanation, latencyMs: Date.now() - startedAt });
          if (status === "failed") failed += 1;
        } catch (error) { if (error instanceof OutOfAiError) throw error; failed += 1; await convex.mutation(api.evaluationEngine.recordOfflineResult, { projectId: body.projectId as never, jobId: body.jobId as never, evaluatorId: evaluator.evaluator._id, evaluatorVersion: evaluator.version.version, datasetItemId: item._id, value: false, dataType: "boolean", status: "error", error: error instanceof Error ? error.message : "Evaluator failed" }); }
      }
    } }, { items: setup.items.length });
    await convex.mutation(api.evaluationEngine.setJobStatus, { projectId: body.projectId as never, jobId: body.jobId as never, status: failed ? "partial" : "completed" });
    return Response.json({ ok: true, failed });
  } catch (error) {
    await convex.mutation(api.evaluationEngine.setJobStatus, { projectId: body.projectId as never, jobId: body.jobId as never, status: "failed", error: error instanceof Error ? error.message : "Evaluation run failed" });
    return Response.json({ error: error instanceof Error ? error.message : "Evaluation run failed" }, { status: error instanceof OutOfAiError ? error.status : 502 });
  }
}
