import { NextRequest } from "next/server";
import { api } from "convex/_generated/api";
import { getAuthedConvexClient } from "@/lib/convex-server";
import { denyWithoutEditAccess } from "@/lib/edit-access";
import { runCodeRule } from "@/lib/evaluator-rules";
import { DEFAULT_SMALL_MODEL, jsonAnswer, ownChatBody, ownKeyErrorMessage } from "@/lib/llm-providers";
import { openOwnConnection } from "@/lib/own-connection";
import { chatUrl } from "@/lib/project-llm";
import { openAiUsage, tracedJsonRequest } from "@/lib/llm-trace";
import { AI_CHECK_LIMIT_MESSAGE } from "@/lib/plan-limits";

type Body = { projectId: string; evaluatorId: string; traceId: string; output: string; expectedOutput?: string };

export async function POST(request: NextRequest) {
  let body: Body;
  try { body = await request.json() as Body; } catch { return Response.json({ error: "Invalid JSON body" }, { status: 422 }); }
  const invalid = (["projectId", "evaluatorId", "traceId", "output"] as const).find((field) => typeof body?.[field] !== "string" || !body[field]);
  if (invalid) return Response.json({ error: `${invalid} must be a non-empty string` }, { status: 422 });
  let convex;
  try {
    convex = await getAuthedConvexClient();
  } catch (error) {
    console.error("Evaluator auth/configuration failed:", error);
    return Response.json({ error: "Authentication or Convex configuration is unavailable" }, { status: 503 });
  }
  let evaluator;
  try {
    const denied = await denyWithoutEditAccess(convex, body.projectId, "Your role can read evaluator results but not run an evaluator. Ask a developer or an admin in your workspace.");
    if (denied) return denied;
    evaluator = await convex.query(api.evaluators.get, { projectId: body.projectId as never, evaluatorId: body.evaluatorId as never });
  } catch (error) {
    console.error("Evaluator lookup failed:", error);
    return Response.json({ error: "Evaluator access could not be verified" }, { status: 403 });
  }
  if (!evaluator) return Response.json({ error: "Evaluator not found or inactive" }, { status: 404 });
  let value: number;
  if (evaluator.type === "code") {
    try { value = runCodeRule(evaluator.criteria, body.output, body.expectedOutput); } catch (error) { return Response.json({ error: error instanceof Error ? error.message : "Code evaluator failed" }, { status: 422 }); }
  } else {
    const { own, stop } = await openOwnConnection(convex, body.projectId);
    if (stop) return stop;
    const key = own?.apiKey ?? process.env.OPENAI_API_KEY;
    if (!key) return Response.json({ error: "Add a model connection in Project settings, or ask the owner to set OPENAI_API_KEY, to use AI judges" }, { status: 503 });
    if (!own && (await convex.mutation(api.evaluators.useAiCheck, { projectId: body.projectId as never })) !== true) {
      return Response.json({ error: AI_CHECK_LIMIT_MESSAGE }, { status: 429 });
    }
    const model = own?.model ?? DEFAULT_SMALL_MODEL;
    const { response, data } = await tracedJsonRequest<{ choices?: Array<{ message?: { content?: string } }>; error?: { message?: string } }>({ provider: own?.provider ?? "openai", model, operation: "AI judge", keySource: own ? "project" : "server", usage: openAiUsage }, () => fetch(own ? chatUrl(own.baseUrl) : "https://api.openai.com/v1/chat/completions", { method: "POST", redirect: "error", headers: { "content-type": "application/json", authorization: "Bearer " + key }, body: JSON.stringify(ownChatBody(model, [{ role: "system", content: "Evaluate the response against the criteria. Return only JSON: {\"score\": number between 0 and 1, \"reason\": string}." }, { role: "user", content: JSON.stringify({ criteria: evaluator.criteria, output: body.output, expectedOutput: body.expectedOutput }) }], { temperature: 0, json: true })) }));
    if (!response.ok) return Response.json({ error: own ? ownKeyErrorMessage(response.status) : data.error?.message || "Judge request failed" }, { status: response.status });
    try { const parsed = jsonAnswer(data.choices?.[0]?.message?.content) as { score?: number; reason?: string }; value = Math.max(0, Math.min(1, Number(parsed.score))); await convex.mutation(api.evaluation.createScore, { projectId: body.projectId as never, traceId: body.traceId, name: evaluator.name, value, dataType: "numeric", source: "llm", comment: parsed.reason }); return Response.json({ value, reason: parsed.reason }); } catch { return Response.json({ error: "Judge returned invalid JSON" }, { status: 502 }); }
  }
  await convex.mutation(api.evaluation.createScore, { projectId: body.projectId as never, traceId: body.traceId, name: evaluator.name, value, dataType: "numeric", source: "code", comment: evaluator.criteria });
  return Response.json({ value });
}
