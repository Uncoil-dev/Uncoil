import { NextRequest } from "next/server";
import { api } from "convex/_generated/api";
import { getAuthedConvexClient } from "@/lib/convex-server";
import { chatUrl, getProjectLlm } from "@/lib/project-llm";
import { ANSWER_MAX_OUTPUT_TOKENS } from "@/lib/ai-cost";
import { AI_DOWN_MESSAGE, hasText, hostedProblem, noReply } from "@/lib/ai-answer";
import { startAi } from "@/lib/free-ai";
import { temperatureField } from "@/lib/openai-chat";
import { openAiUsage, traceOperation, tracedJsonRequest } from "@/lib/llm-trace";

type Body = { projectId: string; experimentId: string };

function compilePrompt(prompt: string, input: string) {
  return prompt.replace(/\{\{\s*(input|question|query)\s*\}\}/gi, input);
}

export async function POST(request: NextRequest) {
  let body: Body;
  try { body = await request.json() as Body; } catch { return Response.json({ error: "Invalid JSON body" }, { status: 422 }); }
  const invalid = (["projectId", "experimentId"] as const).find((field) => typeof body?.[field] !== "string" || !body[field]);
  if (invalid) return Response.json({ error: `${invalid} must be a non-empty string` }, { status: 422 });
  let convex;
  try { convex = await getAuthedConvexClient(); } catch (error) { console.error("Experiment auth/configuration failed:", error); return Response.json({ error: "Authentication or Convex configuration is unavailable" }, { status: 503 }); }
  const own = await getProjectLlm(convex, body.projectId);
  const key = own?.apiKey ?? process.env.OPENAI_API_KEY;
  if (!key) return Response.json({ error: AI_DOWN_MESSAGE }, { status: 503 });
  let setup;
  try { setup = await convex.query(api.experiments.get, { projectId: body.projectId as never, experimentId: body.experimentId as never }); } catch (error) { console.error("Experiment lookup failed:", error); return Response.json({ error: "Experiment access could not be verified" }, { status: 403 }); }
  if (!setup) return Response.json({ error: "Experiment not found or access denied" }, { status: 404 });
  if (!setup.promptVersion) return Response.json({ error: "Choose a prompt version before running this experiment" }, { status: 422 });
  await convex.mutation(api.experiments.setStatus, { projectId: body.projectId as never, experimentId: body.experimentId as never, status: "running" });
  const results: Array<{ itemId: string; ok: boolean }> = [];
  const model = own && !["openai", "custom"].includes(own.provider) ? own.model || "gpt-4o-mini" : setup.experiment.model || setup.promptVersion.model || own?.model || "gpt-4o-mini";
  const promptVersion = setup.promptVersion;
  const stopped = await traceOperation("Experiment", async () => { for (const item of setup.items) {
    const startedAt = Date.now();
    const content = compilePrompt(promptVersion.content, item.input);
    const ai = await startAi({ convex, projectId: body.projectId, own, daily: "prompts", calls: [{ model, input: [content], maxOutputTokens: ANSWER_MAX_OUTPUT_TOKENS }] });
    if (!ai.ok) return ai;
    try {
      const reply = await ai.run(() => tracedJsonRequest<{ choices?: Array<{ message?: { content?: string } }>; error?: { message?: string } }>({ provider: own?.provider ?? "openai", model, operation: "Experiment", keySource: own ? "project" : "server", usage: openAiUsage }, () => fetch(own ? chatUrl(own.baseUrl) : "https://api.openai.com/v1/chat/completions", { method: "POST", redirect: "error", headers: { "content-type": "application/json", authorization: "Bearer " + key }, body: JSON.stringify({ model, ...temperatureField(model, 0.2), ...ai.limit(model, ANSWER_MAX_OUTPUT_TOKENS), messages: [{ role: "user", content }] }) })), hasText).catch(noReply(own));
      const problem = own ? null : hostedProblem(reply);
      if (problem || !reply) throw new Error(problem ?? AI_DOWN_MESSAGE);
      const { response, data } = reply;
      if (!response.ok) throw new Error(data.error?.message || "Provider request failed");
      const output = data.choices?.[0]?.message?.content || "";
      await convex.mutation(api.experiments.recordResult, { projectId: body.projectId as never, experimentId: body.experimentId as never, datasetItemId: item._id, output, latencyMs: Date.now() - startedAt, costUsd: 0 });
      results.push({ itemId: item._id, ok: true });
    } catch (error) {
      await convex.mutation(api.experiments.recordResult, { projectId: body.projectId as never, experimentId: body.experimentId as never, datasetItemId: item._id, output: "", latencyMs: Date.now() - startedAt, costUsd: 0, error: error instanceof Error ? error.message : "Provider request failed" });
      results.push({ itemId: item._id, ok: false });
    }
  } return null; }, { items: setup.items.length });
  await convex.mutation(api.experiments.setStatus, { projectId: body.projectId as never, experimentId: body.experimentId as never, status: !stopped && results.every((result) => result.ok) ? "completed" : "failed" });
  if (stopped) return Response.json({ error: `${results.length ? `Stopped after ${results.length} of ${setup.items.length} rows. ` : ""}${stopped.error}`, results }, { status: stopped.status });
  return Response.json({ ok: true, results });
}
